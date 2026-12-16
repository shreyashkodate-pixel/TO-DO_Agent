import { AsyncLocalStorage } from "node:async_hooks";
import { describe, expect, it, vi } from "vitest";
import { asOwnerId } from "@/domain/ids";
import {
  ConflictError,
  ForbiddenError,
  ModelUnavailableError,
  ValidationError,
} from "@/infrastructure/errors";
import {
  DrizzleUnitOfWork,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface RecordedQuery {
  readonly sql: string;
  readonly params: readonly unknown[];
}

function createScriptedPool(
  handler?: (
    sql: string,
    params: readonly unknown[],
    queryIndex: number,
  ) => Promise<unknown[] | void> | unknown[] | void,
) {
  const queries: RecordedQuery[] = [];
  const releaseCalls: Array<boolean | undefined> = [];
  let queryIndex = 0;

  const client: PostgresPoolClientLike = {
    async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
      const isObj = typeof sqlOrConfig === "object" && sqlOrConfig !== null;
      const sql = isObj ? String((sqlOrConfig as { text: string }).text) : String(sqlOrConfig);
      const params = isObj
        ? ((sqlOrConfig as { values?: readonly unknown[] }).values ?? [])
        : (values ?? []);
      queries.push({ sql, params });
      const idx = queryIndex++;
      const customRows = handler ? await handler(sql, params, idx) : undefined;
      return {
        command: sql.trim().split(/\s+/)[0]?.toUpperCase() ?? "OK",
        rowCount: Array.isArray(customRows) ? customRows.length : 0,
        oid: 0,
        fields: [],
        rows: customRows ?? [],
      } as never;
    },
    release(destroy?: boolean) {
      releaseCalls.push(destroy);
    },
  };

  const pool: PostgresPoolLike = {
    async connect() {
      return client;
    },
    async end() {},
    on() {
      return pool;
    },
  };

  return { pool, client, queries, releaseCalls };
}

describe("WP-2F DrizzleUnitOfWork — Root, Nested Savepoints, Quiescence & Owner Binding", () => {
  it("handles root commit, rollback, error preservation, connect failure, BEGIN/SET ROLE failure, COMMIT failure, and ROLLBACK failure", async () => {
    // 1. Clean commit with lazy owner binding once
    const { pool, queries, releaseCalls } = createScriptedPool();
    const uow = new DrizzleUnitOfWork(pool);

    const committed = await uow.runInTransaction(async () => {
      const a = await uow.withOwnerScope(OWNER_A, async () => "x");
      const b = await uow.withOwnerScope(OWNER_A, async () => "y");
      return a + b;
    });
    expect(committed).toBe("xy");
    expect(queries.map((q) => q.sql)).toEqual([
      "BEGIN",
      'SET LOCAL ROLE "app_runtime"',
      "SELECT set_config('app.current_owner_id', $1, true)",
      "COMMIT",
    ]);
    expect(releaseCalls).toEqual([undefined]);

    // 2. Rollback failure preserves original work error and disposes broken client
    const hooks = { onCleanupError: vi.fn() };
    const rbFail = createScriptedPool((sql) => {
      if (sql === "ROLLBACK") {
        throw new Error("socket closed during rollback");
      }
    });
    await expect(
      new DrizzleUnitOfWork(rbFail.pool, hooks).runInTransaction(async () => {
        throw new ConflictError("primary domain conflict");
      }),
    ).rejects.toThrowError(ConflictError);
    expect(rbFail.releaseCalls).toEqual([true]);
    expect(hooks.onCleanupError).toHaveBeenCalledWith("root_rollback", expect.any(Error));

    // 3. Root COMMIT failure triggers best-effort rollback & broken disposal
    const commitFail = createScriptedPool((sql) => {
      if (sql === "COMMIT") {
        throw { code: "08006" };
      }
    });
    await expect(
      new DrizzleUnitOfWork(commitFail.pool, hooks).runInTransaction(async () => 1),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(commitFail.releaseCalls).toEqual([true]);
    expect(commitFail.queries.map((q) => q.sql)).toContain("ROLLBACK");

    // 4. Hook throwing internally is swallowed cleanly so primary error survives
    const badHookPool = createScriptedPool((sql) => {
      if (sql === "ROLLBACK") {
        throw new Error("rb failed");
      }
    });
    await expect(
      new DrizzleUnitOfWork(badHookPool.pool, {
        onCleanupError: () => {
          throw new Error("hook crashed");
        },
      }).runInTransaction(async () => {
        throw new ValidationError("keep me");
      }),
    ).rejects.toThrowError(ValidationError);

    // 5. SET LOCAL ROLE failure during root BEGIN disposes client immediately
    const roleFail = createScriptedPool((sql) => {
      if (sql.includes("SET LOCAL ROLE")) {
        throw { code: "42501" };
      }
    });
    await expect(
      new DrizzleUnitOfWork(roleFail.pool).runInTransaction(async () => 1),
    ).rejects.toThrowError(ForbiddenError);
    expect(roleFail.releaseCalls).toEqual([true]);

    // 6. Pool connect failure maps safely
    const noConnPool: PostgresPoolLike = {
      async connect() {
        throw { code: "ECONNREFUSED" };
      },
      async end() {},
      on() {
        return noConnPool;
      },
    };
    await expect(
      new DrizzleUnitOfWork(noConnPool).runInTransaction(async () => 1),
    ).rejects.toThrowError(ModelUnavailableError);
  });

  it("handles nested SAVEPOINT success, multi-level LIFO nesting, inner rollback + outer continuation, and savepoint cleanup errors", async () => {
    const { pool, queries, releaseCalls } = createScriptedPool();
    const uow = new DrizzleUnitOfWork(pool);

    // Multi-level nesting: root -> sp_1 (inner rollback) -> sp_2 (commit) -> outer continues
    const out = await uow.runInTransaction(async () => {
      const a = await uow.withOwnerScope(OWNER_A, async () => "outer-start");

      await expect(
        uow.runInTransaction(async () => {
          await uow.withOwnerScope(OWNER_A, async () => "sp1-work");
          await uow.runInTransaction(async () => {
            await uow.withOwnerScope(OWNER_A, async () => "sp2-work");
          });
          throw new ValidationError("inner sp_1 aborted");
        }),
      ).rejects.toThrowError(ValidationError);

      const c = await uow.runInTransaction(async () => {
        await uow.withOwnerScope(OWNER_A, async () => "sp3-work");
        return "outer-nested-ok";
      });

      return `${a}|${c}`;
    });

    expect(out).toBe("outer-start|outer-nested-ok");
    expect(queries.map((q) => q.sql)).toEqual([
      "BEGIN",
      'SET LOCAL ROLE "app_runtime"',
      "SELECT set_config('app.current_owner_id', $1, true)",
      "SAVEPOINT sp_1",
      "SAVEPOINT sp_2",
      "RELEASE SAVEPOINT sp_2",
      "ROLLBACK TO SAVEPOINT sp_1",
      "RELEASE SAVEPOINT sp_1",
      "SAVEPOINT sp_3",
      "RELEASE SAVEPOINT sp_3",
      "COMMIT",
    ]);
    expect(releaseCalls).toEqual([undefined]);

    // Nested error propagation aborts root when uncaught
    const prop = createScriptedPool();
    await expect(
      new DrizzleUnitOfWork(prop.pool).runInTransaction(async () =>
        new DrizzleUnitOfWork(prop.pool).runInTransaction(async () => {
          // Using same instance on outer/inner propagates cleanly:
        }),
      ),
    ).resolves.toBeUndefined();

    const uncaughtUow = new DrizzleUnitOfWork(prop.pool);
    await expect(
      uncaughtUow.runInTransaction(async () =>
        uncaughtUow.runInTransaction(async () => {
          throw new ConflictError("uncaught inner conflict");
        }),
      ),
    ).rejects.toThrowError(ConflictError);
    expect(prop.queries.slice(-3).map((q) => q.sql)).toEqual([
      "ROLLBACK TO SAVEPOINT sp_1",
      "RELEASE SAVEPOINT sp_1",
      "ROLLBACK",
    ]);

    // Savepoint rollback failure preserves primary error and marks connectionBroken = true -> disposes socket
    const spRbFail = createScriptedPool((sql) => {
      if (sql === "ROLLBACK TO SAVEPOINT sp_1") {
        throw new Error("savepoint rollback socket died");
      }
    });
    const hooks = { onCleanupError: vi.fn() };
    const brokenUow = new DrizzleUnitOfWork(spRbFail.pool, hooks);
    await expect(
      brokenUow.runInTransaction(async () => {
        await expect(
          brokenUow.runInTransaction(async () => {
            throw new ValidationError("inner validation kept");
          }),
        ).rejects.toThrowError(ValidationError);

        // Subsequent op inside outer transaction rejects immediately because connectionBroken = true
        await expect(brokenUow.withOwnerScope(OWNER_A, async () => 1)).rejects.toThrowError(
          ModelUnavailableError,
        );
      }),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(hooks.onCleanupError).toHaveBeenCalledWith("savepoint_rollback", expect.any(Error));
    expect(spRbFail.releaseCalls).toEqual([true]);

    // SAVEPOINT creation failure marks connectionBroken on transport error and releases parent mutex
    const spCreateFail = createScriptedPool((sql) => {
      if (sql === "SAVEPOINT sp_1") {
        throw { code: "08006" };
      }
    });
    const spCreateUow = new DrizzleUnitOfWork(spCreateFail.pool);
    await expect(
      spCreateUow.runInTransaction(async () => spCreateUow.runInTransaction(async () => 1)),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(spCreateFail.releaseCalls).toEqual([true]);

    // RELEASE SAVEPOINT failure marks connectionBroken = true
    const spRelFail = createScriptedPool((sql) => {
      if (sql === "RELEASE SAVEPOINT sp_1") {
        throw { code: "57014" };
      }
    });
    const spRelUow = new DrizzleUnitOfWork(spRelFail.pool);
    await expect(
      spRelUow.runInTransaction(async () => spRelUow.runInTransaction(async () => 1)),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(spRelFail.releaseCalls).toEqual([true]);
  });

  it("serializes concurrent Promise.all nested sibling transactions strictly without interleaving savepoints or deadlocking", async () => {
    const events: string[] = [];
    const { pool } = createScriptedPool((sql) => {
      if (
        sql === "COMMIT" ||
        sql.startsWith("SAVEPOINT") ||
        sql.startsWith("RELEASE") ||
        sql.startsWith("ROLLBACK")
      ) {
        events.push(sql);
      }
    });
    const uow = new DrizzleUnitOfWork(pool);

    const gate1 = createDeferred();
    const entered1 = createDeferred();
    let branch2StartedBeforeBranch1Closed = false;
    let branch1Closed = false;

    await uow.runInTransaction(async () => {
      await uow.withOwnerScope(OWNER_A, async () => "bind");

      const p1 = uow.runInTransaction(async () => {
        events.push("enter-branch-1");
        entered1.resolve();
        await gate1.promise;
        await uow.withOwnerScope(OWNER_A, async () => {
          events.push("op-branch-1");
        });
        events.push("exit-branch-1");
        branch1Closed = true;
        return "r1";
      });

      await entered1.promise;

      const p2 = uow.runInTransaction(async () => {
        if (!branch1Closed) {
          branch2StartedBeforeBranch1Closed = true;
        }
        events.push("enter-branch-2");
        await uow.withOwnerScope(OWNER_A, async () => {
          events.push("op-branch-2");
        });
        events.push("exit-branch-2");
        return "r2";
      });

      gate1.resolve();
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toBe("r1");
      expect(r2).toBe("r2");
    });

    expect(branch2StartedBeforeBranch1Closed).toBe(false);
    expect(events).toEqual([
      "SAVEPOINT sp_1",
      "enter-branch-1",
      "op-branch-1",
      "exit-branch-1",
      "RELEASE SAVEPOINT sp_1",
      "SAVEPOINT sp_2",
      "enter-branch-2",
      "op-branch-2",
      "exit-branch-2",
      "RELEASE SAVEPOINT sp_2",
      "COMMIT",
    ]);
  });

  it("enforces ACTIVE -> CLOSING -> CLOSED child-frame quiescence, queued rejection, post-closure rejection, and root dangling rollback", async () => {
    const trace2: string[] = [];
    const pool2 = createScriptedPool((sql) => {
      trace2.push(sql);
    });
    const uow2 = new DrizzleUnitOfWork(pool2.pool);
    const opInSql = createDeferred();
    const releaseSql = createDeferred();
    let childSettled = false;
    let queuedOutcome: Promise<unknown> | undefined;
    let postCloseOutcome: Promise<unknown> | undefined;
    let runInChildSnapshot: (<R>(fn: () => R) => R) | undefined;

    await uow2.runInTransaction(async () => {
      await uow2.withOwnerScope(OWNER_A, async () => "bind");

      const childPromise = uow2
        .runInTransaction(async () => {
          runInChildSnapshot = AsyncLocalStorage.snapshot();
          void uow2
            .withOwnerScope(OWNER_A, async () => {
              opInSql.resolve();
              await releaseSql.promise;
              trace2.push("sql-wire-complete");
            })
            .catch((e: unknown) => e);
          await opInSql.promise;

          // Queued op waiting on ChildFrame.opMutex -> rejected without SQL on CLOSING
          queuedOutcome = uow2
            .withOwnerScope(OWNER_A, async () => {
              trace2.push("BUG-queued-sql-ran");
            })
            .catch((e: unknown) => e);
          return "dangling-return";
        })
        .then(
          () => {
            childSettled = true;
          },
          (err) => {
            childSettled = true;
            throw err;
          },
        );

      await opInSql.promise;
      // Flush microtasks: child callback has returned -> ChildFrame is CLOSING, waiting on releaseSql
      await Promise.resolve();
      await Promise.resolve();
      expect(childSettled).toBe(false);
      expect(trace2).not.toContain("ROLLBACK TO SAVEPOINT sp_1");

      // Post-closure op targeting the closing ChildFrame fails immediately before entering opMutex
      postCloseOutcome = runInChildSnapshot!(() =>
        uow2.withOwnerScope(OWNER_A, async () => {
          trace2.push("BUG-post-close-sql-ran");
        }),
      ).catch((e: unknown) => e);

      releaseSql.resolve();
      await expect(childPromise).rejects.toThrowError(ConflictError);
      expect(childSettled).toBe(true);
    });

    expect(await queuedOutcome).toBeInstanceOf(ConflictError);
    expect(await postCloseOutcome).toBeInstanceOf(ConflictError);
    expect(trace2).not.toContain("BUG-queued-sql-ran");
    expect(trace2).not.toContain("BUG-post-close-sql-ran");
    expect(trace2.indexOf("sql-wire-complete")).toBeLessThan(
      trace2.indexOf("ROLLBACK TO SAVEPOINT sp_1"),
    );

    // Root dangling operation forces root ROLLBACK instead of COMMIT and waits before pool release
    const rootTrace: string[] = [];
    const pool3 = createScriptedPool((sql) => {
      rootTrace.push(sql);
    });
    const uow3 = new DrizzleUnitOfWork(pool3.pool);
    const rootStarted = createDeferred();
    const rootAllowFinish = createDeferred();

    const rPromise = uow3
      .runInTransaction(async () => {
        void uow3.withOwnerScope(OWNER_A, async () => {
          rootStarted.resolve();
          await rootAllowFinish.promise;
          rootTrace.push("root-op-finished");
        });
        await rootStarted.promise;
        return "trying-to-commit";
      })
      .catch((e: unknown) => e);

    await rootStarted.promise;
    await Promise.resolve();
    expect(pool3.releaseCalls).toEqual([]);
    rootAllowFinish.resolve();
    expect(await rPromise).toBeInstanceOf(ConflictError);
    expect(rootTrace).toContain("ROLLBACK");
    expect(rootTrace).not.toContain("COMMIT");
    expect(rootTrace.indexOf("root-op-finished")).toBeLessThan(rootTrace.indexOf("ROLLBACK"));
    expect(pool3.releaseCalls).toEqual([undefined]);
  });

  it("enforces lazy owner binding, cross-owner rejection, rollback restoration of boundOwnerId, standalone RLS tx, and verifyRuntimeRole", async () => {
    const { pool, queries, releaseCalls } = createScriptedPool((sql) => {
      if (sql.includes("pg_roles")) {
        return [{ active_role: "app_runtime", bypass_rls: false }];
      }
      return [];
    });
    const uow = new DrizzleUnitOfWork(pool);

    // Invalid ownerId fails closed before touching pool
    await expect(uow.withOwnerScope("" as never, async () => 1)).rejects.toThrowError(
      ValidationError,
    );
    expect(queries).toHaveLength(0);

    // Standalone operation wraps BEGIN -> SET LOCAL ROLE -> set_config -> op -> COMMIT
    const standalone = await uow.withOwnerScope(OWNER_A, async (_db, owner) => owner);
    expect(standalone).toBe(OWNER_A);
    expect(queries.map((q) => q.sql)).toEqual([
      "BEGIN",
      'SET LOCAL ROLE "app_runtime"',
      "SELECT set_config('app.current_owner_id', $1, true)",
      "COMMIT",
    ]);
    expect(releaseCalls).toEqual([undefined]);

    // Rollback restoration of prior boundOwnerId:
    // Root has boundOwnerId = null; Child binds OWNER_A then aborts -> boundOwnerId restored to null -> Outer binds OWNER_B!
    const qLog: RecordedQuery[] = [];
    const restorePool = createScriptedPool((sql, params) => {
      qLog.push({ sql, params });
    });
    const restoreUow = new DrizzleUnitOfWork(restorePool.pool);

    const boundAfterRestore = await restoreUow.runInTransaction(async () => {
      await expect(
        restoreUow.runInTransaction(async () => {
          await restoreUow.withOwnerScope(OWNER_A, async () => "bound-a");
          throw new ValidationError("abort inner");
        }),
      ).rejects.toThrowError(ValidationError);

      return restoreUow.withOwnerScope(OWNER_B, async (_db, owner) => owner);
    });
    expect(boundAfterRestore).toBe(OWNER_B);
    const setConfigs = qLog.filter((q) => q.sql.includes("set_config"));
    expect(setConfigs.map((q) => q.params)).toEqual([[OWNER_A], [OWNER_B]]);

    // Cross-owner rejection inside active transaction rejects with ForbiddenError before issuing SQL
    await expect(
      restoreUow.runInTransaction(async () => {
        await restoreUow.withOwnerScope(OWNER_A, async () => 1);
        await restoreUow.withOwnerScope(OWNER_B, async () => 2);
      }),
    ).rejects.toThrowError(ForbiddenError);

    // verifyRuntimeRole positive, BYPASSRLS failure, empty rows mock, and connection error
    expect(await uow.verifyRuntimeRole()).toBe(true);

    const bypassPool = createScriptedPool((sql) => {
      if (sql.includes("pg_roles")) {
        return [{ active_role: "app_runtime", bypass_rls: true }];
      }
      return [];
    });
    await expect(new DrizzleUnitOfWork(bypassPool.pool).verifyRuntimeRole()).rejects.toThrowError(
      ForbiddenError,
    );

    const emptyPool = createScriptedPool();
    expect(await new DrizzleUnitOfWork(emptyPool.pool).verifyRuntimeRole()).toBe(false);

    // Connection failure during in-flight child op during CLOSING sets connectionBroken
    const dropDuringChild = createScriptedPool();
    const dropUow = new DrizzleUnitOfWork(dropDuringChild.pool);
    const dropStarted = createDeferred();
    const triggerDrop = createDeferred();
    await expect(
      dropUow.runInTransaction(async () => {
        await expect(
          dropUow.runInTransaction(async () => {
            void dropUow
              .withOwnerScope(OWNER_A, async () => {
                dropStarted.resolve();
                await triggerDrop.promise;
                throw { code: "08006" };
              })
              .catch(() => undefined);
            await dropStarted.promise;
            triggerDrop.resolve();
          }),
        ).rejects.toThrowError(ConflictError);
      }),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(dropDuringChild.releaseCalls).toEqual([true]);

    // Additional edge branches: set_config failure, non-transport child shutdownError,
    // verifyRuntimeRole connection error, standalone connection error, and queued nested closure
    const setCfgFail = createScriptedPool((sql) => {
      if (sql.includes("set_config")) {
        throw { code: "08006" };
      }
    });
    await expect(
      new DrizzleUnitOfWork(setCfgFail.pool).runInTransaction(async () =>
        new DrizzleUnitOfWork(setCfgFail.pool).runInTransaction(async () => 1),
      ),
    ).resolves.toBe(1);

    const setCfgUow = new DrizzleUnitOfWork(setCfgFail.pool);
    await expect(
      setCfgUow.runInTransaction(async () => setCfgUow.withOwnerScope(OWNER_A, async () => 1)),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(setCfgFail.releaseCalls.at(-1)).toBe(true);

    // Non-transport SQL error inside unawaited child op records shutdownError without breaking connection
    const sqlErrPool = createScriptedPool();
    const sqlErrUow = new DrizzleUnitOfWork(sqlErrPool.pool);
    const errOpStarted = createDeferred();
    const releaseErrOp = createDeferred();
    await sqlErrUow.runInTransaction(async () => {
      await expect(
        sqlErrUow.runInTransaction(async () => {
          void sqlErrUow
            .withOwnerScope(OWNER_A, async () => {
              errOpStarted.resolve();
              await releaseErrOp.promise;
              throw { code: "23505" };
            })
            .catch(() => undefined);
          await errOpStarted.promise;
          releaseErrOp.resolve();
        }),
      ).rejects.toThrowError(ConflictError);
    });
    expect(sqlErrPool.releaseCalls).toEqual([undefined]);

    // Standalone operation with connection error destroys broken client cleanly
    const standaloneErrPool = createScriptedPool();
    await expect(
      new DrizzleUnitOfWork(standaloneErrPool.pool).withOwnerScope(OWNER_A, async () => {
        throw new Error("Connection terminated unexpectedly");
      }),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(standaloneErrPool.releaseCalls).toEqual([true]);

    // verifyRuntimeRole connection error + rollback error destroys client
    const roleConnErrPool = createScriptedPool((sql) => {
      if (sql === 'SET LOCAL ROLE "app_runtime"' || sql.includes("pg_roles")) {
        throw { code: "08006" };
      }
      if (sql === "ROLLBACK") {
        throw new Error("rb lost");
      }
    });
    await expect(
      new DrizzleUnitOfWork(roleConnErrPool.pool).verifyRuntimeRole(),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(roleConnErrPool.releaseCalls).toEqual([true]);

    // Queued nested transaction when parent enters CLOSING rejects before SAVEPOINT
    const queuedNestedPool = createScriptedPool();
    const queuedNestedUow = new DrizzleUnitOfWork(queuedNestedPool.pool);
    const parentOpStarted = createDeferred();
    const parentOpRelease = createDeferred();
    let queuedNestedOutcome: Promise<unknown> | undefined;
    await expect(
      queuedNestedUow.runInTransaction(async () => {
        void queuedNestedUow
          .withOwnerScope(OWNER_A, async () => {
            parentOpStarted.resolve();
            await parentOpRelease.promise;
          })
          .catch(() => undefined);
        await parentOpStarted.promise;
        queuedNestedOutcome = queuedNestedUow
          .runInTransaction(async () => "never")
          .catch((e: unknown) => e);
        parentOpRelease.resolve();
      }),
    ).rejects.toThrowError(ConflictError);
    expect(await queuedNestedOutcome).toBeInstanceOf(ConflictError);
    expect(queuedNestedPool.queries.filter((q) => q.sql.startsWith("SAVEPOINT"))).toHaveLength(0);
  });
});
