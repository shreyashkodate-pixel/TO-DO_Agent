import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { asOwnerId, type OwnerId } from "@/domain/ids";
import { ConflictError, ForbiddenError, ModelUnavailableError } from "@/infrastructure/errors";
import type { UnitOfWork } from "../unit-of-work";
import type { PostgresClientHandle, PostgresPoolClientLike, PostgresPoolLike } from "./client";
import {
  isPostgresConnectionError,
  mapDomainErrorToAppError,
  mapPostgresErrorToAppError,
  type DrizzleDb,
} from "./pg-helpers";
import { drizzleSchema } from "./schema";

export type FrameState = "ACTIVE" | "CLOSING" | "CLOSED";

/**
 * Fair FIFO async mutex serializing operations on a single PostgreSQL transaction frame.
 */
class AsyncMutex {
  private locked = false;
  private readonly waiters: Array<() => void> = [];

  async acquire(): Promise<void> {
    if (!this.locked) {
      this.locked = true;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  release(): void {
    const next = this.waiters.shift();
    if (next !== undefined) {
      next();
      return;
    }
    this.locked = false;
  }
}

interface SettledOpResult {
  readonly ok: boolean;
  readonly error?: unknown;
}

export interface RootTxState {
  readonly txId: string;
  readonly client: PostgresPoolClientLike;
  readonly db: DrizzleDb;
  state: FrameState;
  boundOwnerId: OwnerId | null;
  nextSavepointSeq: number;
  connectionBroken: boolean;
}

export interface PgTransactionFrame {
  readonly frameId: string;
  readonly depth: number;
  readonly parent: PgTransactionFrame | null;
  readonly root: RootTxState;
  state: FrameState;
  readonly opMutex: AsyncMutex;
  readonly inFlightOps: Set<Promise<SettledOpResult>>;
  hadDanglingOpsAtClose: boolean;
}

export interface DrizzleUnitOfWorkHooks {
  readonly onCleanupError?: (stage: string, error: unknown) => void;
}

function areAncestorsActive(frame: PgTransactionFrame): boolean {
  if (frame.root.state !== "ACTIVE") {
    return false;
  }
  let current: PgTransactionFrame | null = frame;
  while (current !== null) {
    if (current.state !== "ACTIVE") {
      return false;
    }
    current = current.parent;
  }
  return true;
}

function registerInFlightOp(frame: PgTransactionFrame, opPromise: Promise<unknown>): () => void {
  const tracked: Promise<SettledOpResult> = opPromise.then(
    () => ({ ok: true }),
    (error: unknown) => ({ ok: false, error }),
  );
  frame.inFlightOps.add(tracked);
  return () => {
    frame.inFlightOps.delete(tracked);
  };
}

async function settleFrameInFlightOps(frame: PgTransactionFrame): Promise<{
  readonly hadDangling: boolean;
  readonly shutdownError: unknown;
}> {
  const pending = [...frame.inFlightOps];
  if (pending.length === 0) {
    return { hadDangling: false, shutdownError: undefined };
  }

  frame.hadDanglingOpsAtClose = true;
  const settled = await Promise.all(pending);
  let shutdownError: unknown;

  for (const outcome of settled) {
    if (!outcome.ok) {
      if (isPostgresConnectionError(outcome.error)) {
        frame.root.connectionBroken = true;
      }
      if (shutdownError === undefined && !(outcome.error instanceof ConflictError)) {
        shutdownError = outcome.error;
      }
    }
  }

  frame.inFlightOps.clear();
  return { hadDangling: true, shutdownError };
}

/**
 * Production PostgreSQL Unit of Work implementing Per-Frame opMutex + Single-Active-Leaf
 * AsyncLocalStorage savepoint nesting, `ACTIVE -> CLOSING -> CLOSED` quiescence draining,
 * lazy-bind-once `app.current_owner_id` RLS propagation, and broken-connection disposal (WP-2F).
 */
export class DrizzleUnitOfWork implements UnitOfWork {
  private readonly pool: PostgresPoolLike;
  private readonly txStorage = new AsyncLocalStorage<PgTransactionFrame>();
  private readonly hooks: DrizzleUnitOfWorkHooks | undefined;

  constructor(source: PostgresPoolLike | PostgresClientHandle, hooks?: DrizzleUnitOfWorkHooks) {
    this.pool = "pool" in source ? source.pool : source;
    this.hooks = hooks;
  }

  /**
   * Executes `work` inside a PostgreSQL transaction (root `BEGIN...COMMIT`) or savepoint
   * (`SAVEPOINT...RELEASE/ROLLBACK TO SAVEPOINT`) when invoked inside an active transaction.
   */
  async runInTransaction<T>(work: () => Promise<T>): Promise<T> {
    const parentFrame = this.txStorage.getStore();
    if (parentFrame === undefined) {
      return this.runRootTransaction(work);
    }
    return this.runNestedTransaction(parentFrame, work);
  }

  /**
   * Executes an owner-scoped repository operation within either the active transaction frame
   * (lazy-binding `app.current_owner_id` once and rejecting cross-owner access before SQL)
   * or an implicit single-operation RLS transaction when called outside `runInTransaction`.
   */
  async withOwnerScope<T>(
    ownerId: OwnerId,
    work: (db: DrizzleDb, validOwnerId: OwnerId, client: PostgresPoolClientLike) => Promise<T>,
  ): Promise<T> {
    let validOwnerId: OwnerId;
    try {
      validOwnerId = asOwnerId(ownerId);
    } catch (err) {
      return mapDomainErrorToAppError(err);
    }

    const frame = this.txStorage.getStore();
    if (frame === undefined) {
      return this.runStandaloneOwnerOperation(validOwnerId, work);
    }

    if (!areAncestorsActive(frame)) {
      throw new ConflictError("Active database transaction frame is closing or already closed.");
    }
    if (frame.root.connectionBroken) {
      throw new ModelUnavailableError(
        "Active database transaction connection is broken and cannot continue.",
      );
    }

    let resolveExec!: () => void;
    let rejectExec!: (err: unknown) => void;
    const execGate = new Promise<void>((resolve, reject) => {
      resolveExec = resolve;
      rejectExec = reject;
    });
    const unregister = registerInFlightOp(frame, execGate);

    let opError: unknown;
    let hasOpError = false;
    let acquired = false;
    try {
      await frame.opMutex.acquire();
      acquired = true;

      if (!areAncestorsActive(frame)) {
        throw new ConflictError("Active database transaction context closed before execution.");
      }
      if (frame.root.connectionBroken) {
        throw new ModelUnavailableError(
          "Active database transaction connection is broken and cannot continue.",
        );
      }

      if (frame.root.boundOwnerId === null) {
        try {
          await frame.root.client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [
            validOwnerId,
          ]);
          frame.root.boundOwnerId = validOwnerId;
        } catch (err) {
          if (isPostgresConnectionError(err)) {
            frame.root.connectionBroken = true;
          }
          return mapPostgresErrorToAppError(err);
        }
      } else if (frame.root.boundOwnerId !== validOwnerId) {
        throw new ForbiddenError(
          "Cross-owner operation is forbidden within an active owner-scoped database transaction.",
        );
      }

      try {
        return await work(frame.root.db, validOwnerId, frame.root.client);
      } catch (err) {
        if (isPostgresConnectionError(err)) {
          frame.root.connectionBroken = true;
        }
        return mapPostgresErrorToAppError(err);
      }
    } catch (err) {
      hasOpError = true;
      opError = err;
      throw err;
    } finally {
      if (acquired) {
        frame.opMutex.release();
      }
      unregister();
      if (hasOpError) {
        rejectExec(opError);
      } else {
        resolveExec();
      }
    }
  }

  /**
   * Verifies `app_runtime` role enforcement (`rolbypassrls = false`) inside a read-only transaction.
   */
  async verifyRuntimeRole(): Promise<boolean> {
    let client: PostgresPoolClientLike;
    try {
      client = await this.pool.connect();
    } catch (err) {
      mapPostgresErrorToAppError(err);
    }

    let broken = false;
    try {
      await client.query("BEGIN READ ONLY");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      const res = await client.query<{
        readonly active_role?: string;
        readonly bypass_rls?: boolean;
      }>(
        `SELECT current_user AS active_role, r.rolbypassrls AS bypass_rls
         FROM pg_roles r
         WHERE r.rolname = current_user`,
      );
      await client.query("ROLLBACK");

      const row = res?.rows?.[0];
      if (row === undefined) {
        return false;
      }
      if (row.active_role !== "app_runtime" || row.bypass_rls === true) {
        throw new ForbiddenError("PostgreSQL runtime role failed NOBYPASSRLS verification.");
      }
      return true;
    } catch (err) {
      if (isPostgresConnectionError(err)) {
        broken = true;
      }
      await client.query("ROLLBACK").catch(() => {
        broken = true;
      });
      return mapPostgresErrorToAppError(err);
    } finally {
      client.release(broken ? true : undefined);
    }
  }

  private async runRootTransaction<T>(work: () => Promise<T>): Promise<T> {
    let client: PostgresPoolClientLike;
    try {
      client = await this.pool.connect();
    } catch (err) {
      mapPostgresErrorToAppError(err);
    }

    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release(true);
      mapPostgresErrorToAppError(err);
    }

    const rootState: RootTxState = {
      txId: randomUUID(),
      client,
      db: drizzle(client as never, { schema: drizzleSchema }),
      state: "ACTIVE",
      boundOwnerId: null,
      nextSavepointSeq: 0,
      connectionBroken: false,
    };

    const rootFrame: PgTransactionFrame = {
      frameId: `root_${rootState.txId}`,
      depth: 0,
      parent: null,
      root: rootState,
      state: "ACTIVE",
      opMutex: new AsyncMutex(),
      inFlightOps: new Set(),
      hadDanglingOpsAtClose: false,
    };

    return this.txStorage.run(rootFrame, async () => {
      let workResult!: T;
      let hasWorkError = false;
      let workError: unknown;

      try {
        workResult = await work();
      } catch (err) {
        hasWorkError = true;
        workError = err;
      } finally {
        rootFrame.state = "CLOSING";
        rootState.state = "CLOSING";
      }

      try {
        const { hadDangling, shutdownError } = await settleFrameInFlightOps(rootFrame);

        if (!hasWorkError && !hadDangling && !rootState.connectionBroken) {
          try {
            await client.query("COMMIT");
            return workResult;
          } catch (commitErr) {
            rootState.connectionBroken = true;
            this.reportCleanupError("root_commit", commitErr);
            await client.query("ROLLBACK").catch(() => undefined);
            mapPostgresErrorToAppError(commitErr);
          }
        }

        const primaryError: unknown = hasWorkError
          ? workError
          : hadDangling
            ? new ConflictError(
                "Root database transaction exited while child repository operations were still pending.",
                shutdownError !== undefined ? { shutdownError: String(shutdownError) } : undefined,
              )
            : new ModelUnavailableError(
                "Database connection broke during active root transaction.",
              );

        if (!rootState.connectionBroken) {
          try {
            await client.query("ROLLBACK");
          } catch (rollbackErr) {
            rootState.connectionBroken = true;
            this.reportCleanupError("root_rollback", rollbackErr);
          }
        }

        mapPostgresErrorToAppError(primaryError);
      } finally {
        rootFrame.state = "CLOSED";
        rootState.state = "CLOSED";
        rootFrame.inFlightOps.clear();
        client.release(rootState.connectionBroken ? true : undefined);
      }
    });
  }

  private async runNestedTransaction<T>(
    parentFrame: PgTransactionFrame,
    work: () => Promise<T>,
  ): Promise<T> {
    if (!areAncestorsActive(parentFrame)) {
      throw new ConflictError("Parent database transaction frame is closing or already closed.");
    }
    if (parentFrame.root.connectionBroken) {
      throw new ModelUnavailableError(
        "Active database transaction connection is broken and cannot open savepoint.",
      );
    }

    let resolveNested!: () => void;
    let rejectNested!: (err: unknown) => void;
    const nestedGate = new Promise<void>((resolve, reject) => {
      resolveNested = resolve;
      rejectNested = reject;
    });
    const unregister = registerInFlightOp(parentFrame, nestedGate);

    let nestedError: unknown;
    let hasNestedError = false;
    let parentMutexAcquired = false;
    try {
      await parentFrame.opMutex.acquire();
      parentMutexAcquired = true;

      if (!areAncestorsActive(parentFrame)) {
        throw new ConflictError(
          "Parent database transaction closed before nested savepoint could start.",
        );
      }
      if (parentFrame.root.connectionBroken) {
        throw new ModelUnavailableError(
          "Active database transaction connection is broken and cannot open savepoint.",
        );
      }

      const root = parentFrame.root;
      const priorBoundOwnerId = root.boundOwnerId;
      const spName = `sp_${++root.nextSavepointSeq}`;

      try {
        await root.client.query(`SAVEPOINT ${spName}`);
      } catch (spErr) {
        if (isPostgresConnectionError(spErr)) {
          root.connectionBroken = true;
        }
        mapPostgresErrorToAppError(spErr);
      }

      const childFrame: PgTransactionFrame = {
        frameId: `${parentFrame.frameId}:${spName}`,
        depth: parentFrame.depth + 1,
        parent: parentFrame,
        root,
        state: "ACTIVE",
        opMutex: new AsyncMutex(),
        inFlightOps: new Set(),
        hadDanglingOpsAtClose: false,
      };

      return await this.txStorage.run(childFrame, async () => {
        let workResult!: T;
        let hasWorkError = false;
        let workError: unknown;

        try {
          workResult = await work();
        } catch (err) {
          hasWorkError = true;
          workError = err;
        } finally {
          childFrame.state = "CLOSING";
        }

        try {
          const { hadDangling, shutdownError } = await settleFrameInFlightOps(childFrame);
          const parentStillActive = areAncestorsActive(parentFrame);

          if (!hasWorkError && !hadDangling && parentStillActive && !root.connectionBroken) {
            try {
              await root.client.query(`RELEASE SAVEPOINT ${spName}`);
              childFrame.state = "CLOSED";
              return workResult;
            } catch (releaseErr) {
              root.connectionBroken = true;
              this.reportCleanupError("savepoint_release", releaseErr);
              mapPostgresErrorToAppError(releaseErr);
            }
          }

          const primaryError: unknown = hasWorkError
            ? workError
            : hadDangling
              ? new ConflictError(
                  "Nested database transaction exited while child operations were still pending.",
                  shutdownError !== undefined
                    ? { shutdownError: String(shutdownError) }
                    : undefined,
                )
              : !parentStillActive
                ? new ConflictError(
                    "Ancestor transaction closed during nested savepoint execution.",
                  )
                : new ModelUnavailableError("Database connection broke during nested transaction.");

          if (!root.connectionBroken) {
            try {
              await root.client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
              await root.client.query(`RELEASE SAVEPOINT ${spName}`);
              root.boundOwnerId = priorBoundOwnerId;
            } catch (rollbackErr) {
              root.connectionBroken = true;
              this.reportCleanupError("savepoint_rollback", rollbackErr);
            }
          }

          mapPostgresErrorToAppError(primaryError);
        } finally {
          childFrame.state = "CLOSED";
          childFrame.inFlightOps.clear();
        }
      });
    } catch (err) {
      hasNestedError = true;
      nestedError = err;
      throw err;
    } finally {
      if (parentMutexAcquired) {
        parentFrame.opMutex.release();
      }
      unregister();
      if (hasNestedError) {
        rejectNested(nestedError);
      } else {
        resolveNested();
      }
    }
  }

  private async runStandaloneOwnerOperation<T>(
    validOwnerId: OwnerId,
    work: (db: DrizzleDb, validOwnerId: OwnerId, client: PostgresPoolClientLike) => Promise<T>,
  ): Promise<T> {
    let client: PostgresPoolClientLike;
    try {
      client = await this.pool.connect();
    } catch (err) {
      mapPostgresErrorToAppError(err);
    }

    let shouldDestroy = false;
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [validOwnerId]);
    } catch (err) {
      shouldDestroy = true;
      await client.query("ROLLBACK").catch(() => undefined);
      client.release(true);
      mapPostgresErrorToAppError(err);
    }

    const db = drizzle(client as never, { schema: drizzleSchema });
    try {
      const result = await work(db, validOwnerId, client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      if (isPostgresConnectionError(err)) {
        shouldDestroy = true;
      } else {
        await client.query("ROLLBACK").catch(() => {
          shouldDestroy = true;
        });
      }
      return mapPostgresErrorToAppError(err);
    } finally {
      client.release(shouldDestroy ? true : undefined);
    }
  }

  private reportCleanupError(stage: string, error: unknown): void {
    try {
      this.hooks?.onCleanupError?.(stage, error);
    } catch {
      // Never permit diagnostic hooks to mask primary transaction errors.
    }
  }
}
