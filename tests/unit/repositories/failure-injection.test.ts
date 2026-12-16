import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultOrchestratorRuntime } from "@/agent/orchestrator/default-orchestrator";
import { GET as getReady } from "@/app/api/ready/route";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { asConversationId, asOwnerId } from "@/domain/ids";
import { parseEnv } from "@/infrastructure/env";
import {
  ConflictError,
  ERROR_CODES,
  ModelUnavailableError,
  toSafeErrorPayload,
} from "@/infrastructure/errors";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";
import {
  createPostgresClient,
  DrizzleUnitOfWork,
  redactTraceRecord,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";
import { createInMemoryServicesRuntime } from "@/services/in-memory-runtime";
import { createPostgresServicesRuntime } from "@/services/storage-runtime";

const SECRET_PG_URL = "postgresql://postgres:ultra-secret-pw@db.example.supabase.co:6543/postgres";

function makeDeferred<T = void>() {
  let resolve!: (val: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFakePgClient(options: {
  onQuery: (sql: string, values?: readonly unknown[]) => Promise<unknown> | unknown;
  onRelease?: (destroy?: boolean | Error) => void;
}): PostgresPoolClientLike {
  return {
    async query(sql: string, values?: readonly unknown[]) {
      const result = await options.onQuery(sql, values);
      return (result ?? { command: "OK", rowCount: 1, oid: 0, fields: [], rows: [] }) as never;
    },
    release(destroy?: boolean | Error) {
      options.onRelease?.(destroy);
    },
  };
}

function makePostgresTestClient(pool: PostgresPoolLike) {
  return createPostgresClient({
    config: {
      connectionString: SECRET_PG_URL,
      maxPoolSize: 2,
      connectTimeoutMs: 500,
      statementTimeoutMs: 500,
      sslCaCertPath: undefined,
    },
    ssl: { rejectUnauthorized: true },
    poolFactory: () => pool,
  });
}

describe("WP-2I Deterministic Failure Injection, Cleanup & Non-Masking Traces", () => {
  afterEach(() => {
    resetApiRuntime();
    vi.restoreAllMocks();
  });

  it("handles ECONNREFUSED/ECONNRESET mid-operation, root commit/rollback failures, and preserves primary errors without leaking credentials", async () => {
    const released: Array<boolean | Error | undefined> = [];
    const cleanupErrors: Array<{ stage: string; message: string }> = [];
    let mode: "econnrefused" | "commit_fail" | "rollback_fail" = "econnrefused";

    const fakePool: PostgresPoolLike = {
      async connect() {
        return makeFakePgClient({
          onRelease: (destroy) => released.push(destroy),
          onQuery: async (sql) => {
            const upper = sql.trim().toUpperCase();
            if (mode === "econnrefused" && upper.includes("SELECT")) {
              throw Object.assign(new Error(`connect ECONNREFUSED ${SECRET_PG_URL}`), {
                code: "ECONNREFUSED",
              });
            }
            if (mode === "commit_fail" && upper === "COMMIT") {
              throw Object.assign(new Error(`connection lost on COMMIT ${SECRET_PG_URL}`), {
                code: "57P01",
              });
            }
            if (mode === "rollback_fail" && upper === "ROLLBACK") {
              throw Object.assign(new Error("socket hang up on ROLLBACK"), {
                code: "ECONNRESET",
              });
            }
            return { command: "OK", rowCount: 1, oid: 0, fields: [], rows: [] };
          },
        });
      },
      async end() {},
      on() {
        return fakePool;
      },
    };

    const uow = new DrizzleUnitOfWork(fakePool, {
      onCleanupError: (stage, err) => {
        cleanupErrors.push({
          stage,
          message: err instanceof Error ? err.message : String(err),
        });
      },
    });

    const ownerA = asOwnerId("owner-a");

    // 1. Mid-transaction ECONNREFUSED -> rolls back cleanly and maps to ModelUnavailableError
    await expect(
      uow.withOwnerScope(ownerA, async (_db, _ownerId, client) => client.query("SELECT 1")),
    ).rejects.toBeInstanceOf(ModelUnavailableError);

    // 2. COMMIT failure -> logs root_commit cleanup error, marks client broken, disposes via release(true)
    mode = "commit_fail";
    try {
      await uow.runInTransaction(async () => "never-committed");
      expect.unreachable("Expected COMMIT failure to reject");
    } catch (err) {
      expect(err).toBeInstanceOf(ModelUnavailableError);
      const safe = toSafeErrorPayload(err);
      expect(safe.error.code).toBe(ERROR_CODES.MODEL_UNAVAILABLE);
      expect(JSON.stringify(safe)).not.toContain("ultra-secret-pw");
      expect(JSON.stringify(safe)).not.toContain("db.example.supabase.co");
    }
    expect(cleanupErrors.some((c) => c.stage === "root_commit")).toBe(true);
    expect(released.at(-1)).toBe(true);

    // 3. ROLLBACK failure -> preserves primary domain/application error, disposes broken connection
    mode = "rollback_fail";
    const primaryConflict = new ConflictError("Expected version mismatch must stay primary.");
    await expect(
      uow.runInTransaction(async () => {
        throw primaryConflict;
      }),
    ).rejects.toBe(primaryConflict);
    expect(cleanupErrors.some((c) => c.stage === "root_rollback")).toBe(true);
    expect(released.at(-1)).toBe(true);
  });

  it("handles nested savepoint failures, closing-frame rejections, broken parent, and shutdown dangling-op errors cleanly", async () => {
    const cleanupErrors: string[] = [];
    let failOnSql: string | null = null;
    const queries: string[] = [];

    const fakePool: PostgresPoolLike = {
      async connect() {
        return makeFakePgClient({
          onQuery: async (sql) => {
            queries.push(sql.trim().toUpperCase());
            if (failOnSql && sql.trim().toUpperCase().startsWith(failOnSql)) {
              throw Object.assign(new Error(`Simulated failure at ${failOnSql}`), {
                code: "ECONNRESET",
              });
            }
            return { command: "OK", rowCount: 1, oid: 0, fields: [], rows: [] };
          },
        });
      },
      async end() {},
      on() {
        return fakePool;
      },
    };

    const uow = new DrizzleUnitOfWork(fakePool, {
      onCleanupError: (stage) => cleanupErrors.push(stage),
    });

    // 1. Nested savepoint RELEASE failure -> cleanupError 'savepoint_release', broken connection disposed
    failOnSql = "RELEASE SAVEPOINT";
    await expect(
      uow.runInTransaction(async () => {
        await uow.runInTransaction(async () => "inner-ok");
      }),
    ).rejects.toBeInstanceOf(ModelUnavailableError);
    expect(cleanupErrors).toContain("savepoint_release");

    // 2. Nested savepoint ROLLBACK failure -> preserves primary ConflictError, logs 'savepoint_rollback'
    failOnSql = "ROLLBACK TO SAVEPOINT";
    await expect(
      uow.runInTransaction(async () => {
        await uow.runInTransaction(async () => {
          throw new ConflictError("Inner work conflict must remain primary");
        });
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(cleanupErrors).toContain("savepoint_rollback");

    // 3. SAVEPOINT opening failure -> marks root connectionBroken -> subsequent nested call rejected cleanly
    failOnSql = "SAVEPOINT";
    await expect(
      uow.runInTransaction(async () => {
        await expect(uow.runInTransaction(async () => "sp1")).rejects.toBeInstanceOf(
          ModelUnavailableError,
        );
        await expect(uow.runInTransaction(async () => "sp2")).rejects.toThrow(
          "broken and cannot open savepoint",
        );
        throw new ConflictError("Abort outer cleanly");
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    // 4. Dangling failing operation during root shutdown -> wraps shutdownError safely
    failOnSql = null;
    const gate = makeDeferred<void>();
    let danglingOp: Promise<void> | undefined;
    await expect(
      uow.runInTransaction(async () => {
        danglingOp = uow.withOwnerScope(asOwnerId("owner-a"), async () => {
          await gate.promise;
        });
        // Reject async dangling op shortly after callback exits during settleFrameInFlightOps
        queueMicrotask(() => gate.reject(new Error("dangling boom")));
        return "exited-early";
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(danglingOp).rejects.toBeInstanceOf(ModelUnavailableError);

    // 5. Rejects nested transaction queued on parent once parent enters CLOSING
    let firstNested: Promise<unknown> | undefined;
    let queuedPromise: Promise<unknown> | undefined;
    const holdNested = makeDeferred<void>();
    await expect(
      uow.runInTransaction(async () => {
        // First nested acquires parentMutex and blocks until holdNested resolves
        firstNested = uow.runInTransaction(async () => {
          await holdNested.promise;
        });
        // Second nested waits behind parentMutex; then parent exits immediately while first finishes
        queuedPromise = uow.runInTransaction(async () => "never");
        setTimeout(() => holdNested.resolve(), 10);
        return "parent-exiting";
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(firstNested).rejects.toBeInstanceOf(ConflictError);
    await expect(queuedPromise).rejects.toBeInstanceOf(ConflictError);
  });

  it("handles bounded pool exhaustion/timeout and recovers cleanly for subsequent queries", async () => {
    let activeConnections = 0;
    const maxConnections = 1;
    let simulatePoolExhausted = true;
    const slotReleased = makeDeferred<void>();

    const fakePool: PostgresPoolLike = {
      async connect() {
        if (activeConnections >= maxConnections) {
          if (simulatePoolExhausted) {
            throw Object.assign(new Error("timeout exceeded when trying to connect"), {
              code: "53300",
            });
          }
          await slotReleased.promise;
        }
        activeConnections += 1;
        return makeFakePgClient({
          onQuery: async (sql) => {
            if (sql.includes("server_version_num") || sql.includes("SELECT 1")) {
              return { rows: [{ server_version_num: 170012, ok: 1 }] };
            }
            return { rows: [{ current_role: "app_runtime" }] };
          },
          onRelease: () => {
            activeConnections -= 1;
            slotReleased.resolve();
          },
        });
      },
      async end() {},
      on() {
        return fakePool;
      },
    };

    const pgClient = makePostgresTestClient(fakePool);
    const uow = new DrizzleUnitOfWork(fakePool);
    const blocker = makeDeferred<void>();

    // Occupy the single pool slot
    const runningTx = uow.runInTransaction(async () => {
      await blocker.promise;
      return "first-ok";
    });

    // Wait a microtask so runningTx holds the connection
    await Promise.resolve();
    await Promise.resolve();

    // 2nd caller hits pool exhaustion -> maps cleanly to ModelUnavailableError
    await expect(uow.runInTransaction(async () => "blocked")).rejects.toBeInstanceOf(
      ModelUnavailableError,
    );

    // Release 1st slot -> pool recovers completely
    simulatePoolExhausted = false;
    blocker.resolve();
    await expect(runningTx).resolves.toBe("first-ok");
    const health = await pgClient.checkHealth();
    expect(health.ok).toBe(true);
    expect(health.serverVersionNum).toBe(170012);
  });

  it("maps SQLSTATE 57014 (query timeout) and 40P01/40001 (deadlock/serialization) properly", async () => {
    let errorToThrow: { code: string; message: string } | null = null;
    const fakePool: PostgresPoolLike = {
      async connect() {
        return makeFakePgClient({
          onQuery: async (sql) => {
            if (sql.trim().toUpperCase().startsWith("SELECT") && errorToThrow) {
              throw Object.assign(new Error(errorToThrow.message), { code: errorToThrow.code });
            }
            return { command: "OK", rowCount: 0, oid: 0, fields: [], rows: [] };
          },
        });
      },
      async end() {},
      on() {
        return fakePool;
      },
    };

    const uow = new DrizzleUnitOfWork(fakePool);
    const owner = asOwnerId("owner-a");

    errorToThrow = { code: "57014", message: "canceling statement due to statement timeout" };
    await expect(
      uow.withOwnerScope(owner, async (_db, _id, client) => client.query("SELECT 1")),
    ).rejects.toBeInstanceOf(ModelUnavailableError);

    errorToThrow = { code: "40P01", message: "deadlock detected" };
    await expect(
      uow.withOwnerScope(owner, async (_db, _id, client) => client.query("SELECT 1")),
    ).rejects.toBeInstanceOf(ConflictError);

    errorToThrow = {
      code: "40001",
      message: "could not serialize access due to concurrent update",
    };
    await expect(
      uow.withOwnerScope(owner, async (_db, _id, client) => client.query("SELECT 1")),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("keeps primary orchestrator & task writes resilient on execution-trace DB failure and blocks secret leakage in /api/ready", async () => {
    const memServices = createInMemoryServicesRuntime({
      env: parseEnv({
        NODE_ENV: "test",
        IDENTITY_MODE: "synthetic",
        ENABLE_SYNTHETIC_IDENTITY: "true",
        AI_MODE: "mock",
      }),
      clock: { nowIso: () => "2026-12-17T10:00:00.000Z" },
    });

    const failingTracePort = {
      async startRun() {
        throw new ModelUnavailableError("Trace DB startRun unreachable");
      },
      async recordToolStep() {
        throw new ModelUnavailableError("Trace DB recordToolStep unreachable");
      },
      async finishRun() {
        throw new ModelUnavailableError("Trace DB finishRun unreachable");
      },
    };

    const env = parseEnv({
      NODE_ENV: "test",
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
      AI_MODE: "mock",
    });

    const warnings: string[] = [];
    const orchestratorRuntime = createDefaultOrchestratorRuntime({
      taskToolsDeps: {
        taskService: memServices.taskService,
        confirmationService: memServices.confirmationService,
      },
      conversationHistoryPort: memServices.conversationService,
      executionTracePort: failingTracePort,
      env,
      clock: { nowIso: () => "2026-12-17T10:00:00.000Z" },
      logger: {
        debug: () => undefined,
        info: () => undefined,
        warn: (msg) => warnings.push(msg),
        error: () => undefined,
      },
      mockScenarios: [
        {
          id: "trace-resilience-create",
          match: (ctx) => ctx.latestUserText.includes("Trace resilience"),
          steps: [
            {
              type: "tool-calls",
              calls: [
                {
                  toolCallId: "tc-res-1",
                  toolName: "createTask",
                  input: { title: "Primary work succeeds despite trace failure" },
                },
              ],
            },
            { type: "text", chunks: ["Created task even though trace DB failed."] },
          ],
        },
      ],
    });

    const identity = await createTestIdentityResolver({
      env,
      testOverrideOwnerId: "owner-a",
    }).resolve();
    const conv = await memServices.conversationService.createConversation(
      { identity, requestId: "req-tr-conv", timezone: "UTC" },
      { title: "Trace failure resilience" },
    );

    // Case A: startRun throws DB error -> orchestrator warns & completes primary task creation
    const streamRun = orchestratorRuntime.orchestrator.stream({
      trustedContext: {
        identity,
        requestId: "req-tr-turn-1",
        timezone: "UTC",
      },
      request: {
        conversationId: asConversationId(conv.id),
        message: "Trace resilience A",
        clientRequestId: "c-tr-1",
      },
    });
    const readerA = streamRun.stream.getReader();
    while (!(await readerA.read()).done) {
      // drain object stream
    }
    const outcomeA = await streamRun.outcome;

    expect(outcomeA.status).toBe("COMPLETED");
    expect(warnings).toContain("orchestrator.start_trace_failed");

    // Case B: startRun succeeds, but finishRun throws -> still completes primary response cleanly
    const partialFailTraceRuntime = createDefaultOrchestratorRuntime({
      taskToolsDeps: {
        taskService: memServices.taskService,
        confirmationService: memServices.confirmationService,
      },
      conversationHistoryPort: memServices.conversationService,
      executionTracePort: {
        startRun: (input) => memServices.executionTraceService.startRun(input),
        recordToolStep: async () => {
          throw new ModelUnavailableError("Trace DB recordToolStep down");
        },
        finishRun: async () => {
          throw new ModelUnavailableError("Trace DB finishRun down");
        },
      },
      env,
      clock: { nowIso: () => "2026-12-17T10:00:00.000Z" },
      logger: {
        debug: () => undefined,
        info: () => undefined,
        warn: (msg) => warnings.push(msg),
        error: () => undefined,
      },
      mockScenarios: [
        {
          id: "trace-resilience-finish",
          match: (ctx) => ctx.latestUserText.includes("Trace finish resilience"),
          steps: [{ type: "text", chunks: ["Completed even though finishRun failed."] }],
        },
      ],
    });
    const streamRunB = partialFailTraceRuntime.orchestrator.stream({
      trustedContext: {
        identity,
        requestId: "req-tr-turn-2",
        timezone: "UTC",
      },
      request: {
        conversationId: asConversationId(conv.id),
        message: "Trace finish resilience",
        clientRequestId: "c-tr-2",
      },
    });
    const readerB = streamRunB.stream.getReader();
    while (!(await readerB.read()).done) {
      // drain object stream
    }
    const outcomeB = await streamRunB.outcome;
    expect(outcomeB.status).toBe("COMPLETED");
    expect(warnings).toContain("orchestrator.finish_trace_failed");

    const tasks = await memServices.taskService.list(
      { identity, requestId: "req-tr-list", timezone: "UTC" },
      { view: "inbox" },
    );
    expect(tasks.items.map((t) => t.title)).toContain(
      "Primary work succeeds despite trace failure",
    );

    // /api/ready secret-safe failure check with poisoned credential message in PG error
    const failingPool: PostgresPoolLike = {
      async connect() {
        throw new Error(`FATAL password authentication failed for ${SECRET_PG_URL}`);
      },
      async end() {},
      on() {
        return failingPool;
      },
    };
    const pgClient = makePostgresTestClient(failingPool);
    const pgEnv = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: SECRET_PG_URL,
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
      AI_MODE: "mock",
    });
    const pgServices = createPostgresServicesRuntime({
      env: pgEnv,
      postgresClient: pgClient,
    });
    const apiRuntime = createApiRuntime({
      env: pgEnv,
      services: pgServices,
      identityResolver: createTestIdentityResolver({
        env: pgEnv,
        testOverrideOwnerId: "owner-a",
      }),
    });
    setTestApiRuntime(apiRuntime);

    const readyRes = await getReady(new Request("http://localhost/api/ready"));
    expect(readyRes.status).toBe(503);
    const bodyText = await readyRes.text();
    expect(bodyText).toContain(ERROR_CODES.MODEL_UNAVAILABLE);
    expect(bodyText).not.toContain("ultra-secret-pw");
    expect(bodyText).not.toContain("db.example.supabase.co");
    expect(redactTraceRecord({ db: SECRET_PG_URL }).db).toBe("postgresql://[REDACTED]");
  });
});
