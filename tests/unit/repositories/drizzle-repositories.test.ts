import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  asAgentRunId,
  asConversationId,
  asOwnerId,
  asPendingActionId,
  asTaskId,
} from "@/domain/ids";
import {
  ConflictError,
  ForbiddenError,
  ModelUnavailableError,
  NotFoundError,
  ValidationError,
} from "@/infrastructure/errors";
import {
  createDrizzleRepositories,
  DrizzleAgentRunRepository,
  DrizzleConversationRepository,
  DrizzlePendingActionRepository,
  DrizzleTaskRepository,
  isValidUuid,
  mapDomainErrorToAppError,
  mapPostgresErrorToAppError,
  PostgresOwnerScope,
  redactTraceRecord,
  toNullableUtcIso,
  toUtcIso,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");
const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";

function makeTaskRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-16T10:00:00.000Z");
  return {
    id: UUID_1,
    ownerId: OWNER_A,
    parentTaskId: null,
    projectId: null,
    title: "Sample task",
    description: null,
    status: "TODO",
    priority: "MEDIUM",
    dueAt: null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    completedAt: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    ...overrides,
  };
}

function makeConversationRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-16T10:00:00.000Z");
  return {
    id: UUID_1,
    ownerId: OWNER_A,
    title: "Chat",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeMessageRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-16T10:00:00.000Z");
  return {
    id: UUID_2,
    conversationId: UUID_1,
    ownerId: OWNER_A,
    role: "user",
    parts: [{ type: "text", text: "Hello" }],
    partsSchemaVersion: 1,
    clientRequestId: "req-1",
    createdAt: now,
    ...overrides,
  };
}

function makePendingRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-16T10:00:00.000Z");
  const expiresAt = new Date("2026-12-16T10:10:00.000Z");
  return {
    id: UUID_2,
    ownerId: OWNER_A,
    conversationId: null,
    actionType: "TASK_PURGE",
    resourceType: "task",
    resourceId: UUID_1,
    summary: "Purge task",
    payload: { expectedVersion: 1 },
    status: "PENDING",
    createdAt: now,
    expiresAt,
    resolvedAt: null,
    ...overrides,
  };
}

function makeRunRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-16T10:00:00.000Z");
  return {
    id: UUID_2,
    ownerId: OWNER_A,
    conversationId: UUID_1,
    requestId: "req-run-1",
    status: "RUNNING",
    stepCount: 0,
    startedAt: now,
    completedAt: null,
    errorCode: null,
    usageSummary: null,
    ...overrides,
  };
}

function makeTraceRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-16T10:00:00.000Z");
  return {
    id: UUID_3,
    runId: UUID_2,
    ownerId: OWNER_A,
    agentId: "task-agent",
    agentVersion: "1.0.0",
    toolId: "createTask",
    toolVersion: "1.0.0",
    stepIndex: 1,
    status: "COMPLETED",
    redactedArgsSummary: { title: "Safe" },
    resultSummary: { ok: true },
    errorCode: null,
    durationMs: 12,
    createdAt: now,
    ...overrides,
  };
}

/**
 * Normalizes drizzle node-postgres QueryResult: drizzle calls client.query({ text, values, rowMode: 'array' })
 * or client.query(sqlString, params). Our mock converts row objects to array-mode rows when rowMode === 'array'.
 */
function createQueuedPool(
  resolver: (sql: string, params: readonly unknown[], callIndex: number) => unknown[],
) {
  const queries: Array<{ sql: string; params: readonly unknown[] }> = [];
  const releaseSpy = vi.fn();
  let appQueryCount = 0;

  const client: PostgresPoolClientLike = {
    async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
      const isObj = typeof sqlOrConfig === "object" && sqlOrConfig !== null;
      const text = isObj ? String((sqlOrConfig as { text: string }).text) : String(sqlOrConfig);
      const params = isObj
        ? ((sqlOrConfig as { values?: readonly unknown[] }).values ?? [])
        : (values ?? []);
      const rowMode = isObj ? (sqlOrConfig as { rowMode?: string }).rowMode : undefined;

      queries.push({ sql: text, params });
      const trimmed = text.trim().toUpperCase();
      if (
        trimmed === "BEGIN" ||
        trimmed === "COMMIT" ||
        trimmed === "ROLLBACK" ||
        trimmed.startsWith("SET LOCAL ROLE") ||
        trimmed.startsWith("SELECT SET_CONFIG")
      ) {
        return { command: trimmed, rowCount: 0, oid: 0, fields: [], rows: [] } as never;
      }

      const rows = resolver(text, params, appQueryCount++);
      if (rowMode === "array") {
        const arrayRows = rows.map((row) =>
          typeof row === "object" && row !== null ? Object.values(row) : row,
        );
        return {
          command: "SELECT",
          rowCount: arrayRows.length,
          oid: 0,
          fields: [],
          rows: arrayRows,
        } as never;
      }
      return {
        command: "SELECT",
        rowCount: rows.length,
        oid: 0,
        fields: [],
        rows,
      } as never;
    },
    release: releaseSpy,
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

  return { pool, client, queries, releaseSpy };
}

describe("WP-2E PostgresOwnerScope, error mapping, and trace redaction", () => {
  it("validates UUIDs, timestamps, domain/PG error mappings, and trace secret redaction", () => {
    expect(isValidUuid(UUID_1)).toBe(true);
    expect(isValidUuid("nonexistent")).toBe(false);
    expect(isValidUuid(null)).toBe(false);

    expect(toUtcIso("2026-12-16T10:00:00+02:00")).toBe("2026-12-16T08:00:00.000Z");
    expect(toNullableUtcIso(null)).toBeNull();
    expect(toNullableUtcIso(new Date("2026-12-16T10:00:00.000Z"))).toBe("2026-12-16T10:00:00.000Z");

    expect(() => mapDomainErrorToAppError(new Error("raw"))).toThrow("raw");

    expect(() => mapPostgresErrorToAppError(new NotFoundError("already mapped"))).toThrowError(
      NotFoundError,
    );
    expect(() =>
      mapPostgresErrorToAppError({ code: "23503", constraint: "tasks_parent_same_owner_fk" }),
    ).toThrowError(NotFoundError);
    expect(() =>
      mapPostgresErrorToAppError({
        code: "23503",
        constraint: "messages_conversation_same_owner_fk",
      }),
    ).toThrowError(NotFoundError);
    expect(() =>
      mapPostgresErrorToAppError({
        code: "23503",
        constraint: "tool_executions_run_same_owner_fk",
      }),
    ).toThrowError(NotFoundError);
    expect(() =>
      mapPostgresErrorToAppError({ code: "23503", constraint: "other_fk" }),
    ).toThrowError(NotFoundError);
    expect(() => mapPostgresErrorToAppError({ code: "23505" })).toThrowError(ConflictError);
    expect(() =>
      mapPostgresErrorToAppError({ code: "23514", constraint: "tasks_non_self_parent_chk" }),
    ).toThrowError(ValidationError);
    expect(() =>
      mapPostgresErrorToAppError({ code: "23514", constraint: "other_chk" }),
    ).toThrowError(ValidationError);
    expect(() => mapPostgresErrorToAppError({ code: "22P02" })).toThrowError(ValidationError);
    expect(() => mapPostgresErrorToAppError({ code: "42501" })).toThrowError(ForbiddenError);
    expect(() => mapPostgresErrorToAppError({ code: "40001" })).toThrowError(ConflictError);
    expect(() => mapPostgresErrorToAppError({ cause: { code: "57014" } })).toThrowError(
      ModelUnavailableError,
    );
    expect(() => mapPostgresErrorToAppError({ code: "08006" })).toThrowError(ModelUnavailableError);
    expect(() => mapPostgresErrorToAppError(new Error("unknown driver bug"))).toThrowError(
      ModelUnavailableError,
    );

    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    const redacted = redactTraceRecord({
      password: "secret",
      apiKey: "sk-123",
      promptTokens: 15,
      uri: "postgresql://postgres:secret@host:5432/postgres",
      date: new Date("2026-12-16T00:00:00.000Z"),
      nested: [circular],
    });
    expect(redacted.password).toBe("[REDACTED]");
    expect(redacted.apiKey).toBe("[REDACTED]");
    expect(redacted.promptTokens).toBe(15);
    expect(redacted.uri).toBe("postgresql://[REDACTED]");
    expect(redacted.date).toBe("2026-12-16T00:00:00.000Z");
    expect(redacted.nested).toEqual([{ ok: true, self: "[Circular]" }]);
  });

  it("enforces SET LOCAL ROLE app_runtime, set_config, pool failure handling, and broken-client disposal", async () => {
    const { pool, queries, releaseSpy } = createQueuedPool(() => []);
    const scope = new PostgresOwnerScope(pool);

    // Fails closed on invalid ownerId before touching the pool
    await expect(scope.withOwner("" as never, async () => 1)).rejects.toThrowError(ValidationError);
    expect(queries).toHaveLength(0);

    await scope.withOwner(OWNER_A, async (_db, owner) => owner);
    expect(queries.map((q) => q.sql)).toEqual([
      "BEGIN",
      'SET LOCAL ROLE "app_runtime"',
      "SELECT set_config('app.current_owner_id', $1, true)",
      "COMMIT",
    ]);
    expect(queries[2]?.params).toEqual([OWNER_A]);
    expect(releaseSpy).toHaveBeenCalledWith(undefined);

    // Pool connect failure maps to ModelUnavailableError
    const failingPool: PostgresPoolLike = {
      async connect() {
        throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
      },
      async end() {},
      on() {
        return failingPool;
      },
    };
    await expect(
      new PostgresOwnerScope(failingPool).withOwner(OWNER_A, async () => 1),
    ).rejects.toThrowError(ModelUnavailableError);

    // Rollback failure destroys broken client via release(true) while preserving primary error
    const brokenRelease = vi.fn();
    const brokenClient: PostgresPoolClientLike = {
      async query(text) {
        const upper = String(text).trim().toUpperCase();
        if (upper === "ROLLBACK") {
          throw new Error("socket lost on rollback");
        }
        return { command: upper, rowCount: 0, oid: 0, fields: [], rows: [] } as never;
      },
      release: brokenRelease,
    };
    const brokenPool: PostgresPoolLike = {
      async connect() {
        return brokenClient;
      },
      async end() {},
      on() {
        return brokenPool;
      },
    };
    await expect(
      new PostgresOwnerScope(brokenPool).withOwner(OWNER_A, async () => {
        throw new ConflictError("primary domain conflict");
      }),
    ).rejects.toThrowError(ConflictError);
    expect(brokenRelease).toHaveBeenCalledWith(true);

    // Failures during SET LOCAL ROLE destroy the socket cleanly
    const badRoleRelease = vi.fn();
    const badRolePool: PostgresPoolLike = {
      async connect() {
        return {
          async query(text) {
            if (String(text).includes("SET LOCAL ROLE")) {
              throw { code: "42501" };
            }
            return { command: "BEGIN", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
          },
          release: badRoleRelease,
        };
      },
      async end() {},
      on() {
        return badRolePool;
      },
    };
    await expect(
      new PostgresOwnerScope(badRolePool).withOwner(OWNER_A, async () => 1),
    ).rejects.toThrowError(ForbiddenError);
    expect(badRoleRelease).toHaveBeenCalledWith(true);
  });

  it("manages single-level ambient runTransaction, cross-owner rejection, and nested rejection", async () => {
    const { pool, queries } = createQueuedPool(() => []);
    const scope = new PostgresOwnerScope(pool);

    // Same-owner multi-op transaction binds once and commits once
    const out = await scope.runTransaction(async () => {
      const a = await scope.withOwner(OWNER_A, async () => 1);
      const b = await scope.withOwner(OWNER_A, async () => 2);
      return a + b;
    });
    expect(out).toBe(3);
    expect(queries.filter((q) => q.sql === "BEGIN")).toHaveLength(1);
    expect(queries.filter((q) => q.sql === "COMMIT")).toHaveLength(1);

    // Cross-owner call inside active transaction rejects and triggers rollback
    await expect(
      scope.runTransaction(async () => {
        await scope.withOwner(OWNER_A, async () => 1);
        await scope.withOwner(OWNER_B, async () => 2);
      }),
    ).rejects.toThrowError(ForbiddenError);
    expect(queries.filter((q) => q.sql === "ROLLBACK").length).toBeGreaterThanOrEqual(1);

    // Nested runTransaction succeeds via SAVEPOINT in WP-2F
    const nestedOut = await scope.runTransaction(async () => {
      const outer = await scope.withOwner(OWNER_A, async () => 1);
      const inner = await scope.runTransaction(async () => scope.withOwner(OWNER_A, async () => 2));
      return outer + inner;
    });
    expect(nestedOut).toBe(3);
    expect(queries.some((q) => q.sql === "SAVEPOINT sp_1")).toBe(true);
    expect(queries.some((q) => q.sql === "RELEASE SAVEPOINT sp_1")).toBe(true);

    // Unawaited queued operation inside runTransaction triggers root dangling rollback + ConflictError
    let pendingOutcome: Promise<unknown> | undefined;
    await expect(
      scope.runTransaction(async () => {
        let markFirstStarted!: () => void;
        const firstStarted = new Promise<void>((resolve) => {
          markFirstStarted = resolve;
        });
        void scope.withOwner(OWNER_A, async () => {
          markFirstStarted();
          await new Promise((resolve) => setTimeout(resolve, 15));
          return 1;
        });
        await firstStarted;
        pendingOutcome = scope.withOwner(OWNER_A, async () => 9).catch((err: unknown) => err);
        return 1;
      }),
    ).rejects.toThrowError(ConflictError);
    expect(await pendingOutcome).toBeInstanceOf(ConflictError);

    // Error thrown inside runTransaction rolls back and maps PG error cleanly
    await expect(
      scope.runTransaction(async () =>
        scope.withOwner(OWNER_A, async () => {
          throw { code: "23505" };
        }),
      ),
    ).rejects.toThrowError(ConflictError);

    // Finalize COMMIT failure destroys broken client and surfaces mapped error
    const commitFailRelease = vi.fn();
    const commitFailPool: PostgresPoolLike = {
      async connect() {
        return {
          async query(text) {
            const upper = String(text).trim().toUpperCase();
            if (upper === "COMMIT") {
              throw { code: "08006" };
            }
            return { command: upper, rowCount: 0, oid: 0, fields: [], rows: [] } as never;
          },
          release: commitFailRelease,
        };
      },
      async end() {},
      on() {
        return commitFailPool;
      },
    };
    const commitFailScope = new PostgresOwnerScope(commitFailPool);
    await expect(
      commitFailScope.runTransaction(async () => commitFailScope.withOwner(OWNER_A, async () => 1)),
    ).rejects.toThrowError(ModelUnavailableError);
    expect(commitFailRelease).toHaveBeenCalledWith(true);

    // Bundle UnitOfWork delegates cleanly to PostgresOwnerScope.runTransaction
    const bundle = createDrizzleRepositories({ pool } as never);
    const uowValue = await bundle.unitOfWork.runInTransaction(async () =>
      bundle.scope.withOwner(OWNER_A, async () => 42),
    );
    expect(uowValue).toBe(42);
  });
});

describe("WP-2E Drizzle repository offline contract, error, and branch coverage", () => {
  it("DrizzleTaskRepository handles non-UUID safety, query/cursor validation, updates, and purge checks", async () => {
    const taskRow = makeTaskRow({ deletedAt: new Date("2026-12-16T10:05:00.000Z") });
    let nextQueue: unknown[][] = [];
    const { pool } = createQueuedPool(() => nextQueue.shift() ?? []);
    const scope = new PostgresOwnerScope(pool);
    const repo = new DrizzleTaskRepository(scope);

    // Non-UUID lookups & parentTaskId short-circuit cleanly
    expect(await repo.findById(OWNER_A, asTaskId("missing"))).toBeNull();
    expect(await repo.update(OWNER_A, asTaskId("missing"), { title: "x" })).toBeNull();
    expect(
      await repo.softDelete(OWNER_A, asTaskId("missing"), "2026-12-16T10:00:00.000Z"),
    ).toBeNull();
    expect(await repo.restore(OWNER_A, asTaskId("missing"), "2026-12-16T10:00:00.000Z")).toBeNull();
    expect(
      await repo.purge(OWNER_A, asTaskId("missing"), {
        confirmedActionId: asPendingActionId(UUID_2),
      }),
    ).toBe(false);
    await expect(
      repo.create(OWNER_A, { title: "Bad parent", parentTaskId: asTaskId("not-a-uuid") }),
    ).rejects.toThrowError(NotFoundError);
    expect(await repo.list(OWNER_A, { parentTaskId: asTaskId("not-a-uuid") })).toEqual({
      items: [],
      nextCursor: null,
      totalCount: 0,
    });

    // Create + validation mapping
    await expect(repo.create(OWNER_A, { title: "   " })).rejects.toThrowError(ValidationError);
    nextQueue = [[makeTaskRow()]];
    const created = await repo.create(OWNER_A, { title: "Created", dueAt: null });
    expect(created.id).toBe(UUID_1);

    // List validation branches & all view/sort/cursor permutations
    await expect(repo.list(OWNER_A, { view: "bad" as never })).rejects.toThrowError(
      ValidationError,
    );
    await expect(repo.list(OWNER_A, { sortBy: "bad" as never })).rejects.toThrowError(
      ValidationError,
    );
    await expect(repo.list(OWNER_A, { sortOrder: "bad" as never })).rejects.toThrowError(
      ValidationError,
    );
    await expect(repo.list(OWNER_A, { limit: 0 })).rejects.toThrowError(ValidationError);
    await expect(repo.list(OWNER_A, { cursor: "not-base64-json" })).rejects.toThrowError(
      ValidationError,
    );

    const dueCursor = Buffer.from(
      JSON.stringify({
        v: 1,
        sortBy: "dueAt",
        sortOrder: "asc",
        lastSortValue: null,
        lastId: UUID_1,
      }),
      "utf8",
    ).toString("base64url");
    nextQueue = [[{ count: 1 }], [makeTaskRow(), makeTaskRow({ id: UUID_2 })]];
    const paged = await repo.list(OWNER_A, {
      view: "today",
      timezone: "Asia/Kolkata",
      dueBefore: "2026-12-30T00:00:00.000Z",
      dueAfter: "2026-12-01T00:00:00.000Z",
      search: "100%_test",
      priority: "HIGH",
      status: "TODO",
      excludeCompleted: true,
      parentTaskId: null,
      sortBy: "dueAt",
      sortOrder: "asc",
      cursor: dueCursor,
      limit: 1,
    });
    expect(paged.items).toHaveLength(1);
    expect(paged.nextCursor).not.toBeNull();

    // Verify all other sort cursors execute cleanly
    for (const [sortBy, lastSortValue] of [
      ["createdAt", "2026-12-16T10:00:00.000Z"],
      ["updatedAt", "2026-12-16T10:00:00.000Z"],
      ["priority", 3],
      ["title", "alpha"],
    ] as const) {
      const c = Buffer.from(
        JSON.stringify({ v: 1, sortBy, sortOrder: "desc", lastSortValue, lastId: UUID_1 }),
        "utf8",
      ).toString("base64url");
      nextQueue = [[{ count: 0 }], []];
      const res = await repo.list(OWNER_A, {
        view: sortBy === "createdAt" ? "upcoming" : sortBy === "priority" ? "inbox" : "completed",
        sortBy,
        sortOrder: "desc",
        cursor: c,
      });
      expect(res.totalCount).toBe(0);
    }

    // Update self-parent / non-UUID parent / expectedVersion conflict
    nextQueue = [[makeTaskRow()]];
    await expect(
      repo.update(OWNER_A, asTaskId(UUID_1), { parentTaskId: asTaskId(UUID_1) }),
    ).rejects.toThrowError(ValidationError);

    nextQueue = [[makeTaskRow()]];
    await expect(
      repo.update(OWNER_A, asTaskId(UUID_1), { parentTaskId: asTaskId("nonexistent") }),
    ).rejects.toThrowError(NotFoundError);

    nextQueue = [[makeTaskRow({ version: 2 })]];
    await expect(
      repo.update(OWNER_A, asTaskId(UUID_1), { title: "Stale" }, { expectedVersion: 1 }),
    ).rejects.toThrowError(ConflictError);

    // Purge guard rails: active task -> Conflict; invalid proof -> Forbidden; wrong status -> Conflict; ok -> true
    nextQueue = [[makeTaskRow({ deletedAt: null })]];
    await expect(
      repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: asPendingActionId(UUID_2) }),
    ).rejects.toThrowError(ConflictError);

    nextQueue = [[taskRow]];
    await expect(
      repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: asPendingActionId("bad") }),
    ).rejects.toThrowError(ForbiddenError);

    nextQueue = [[taskRow], [makePendingRow({ status: "PENDING" })]];
    await expect(
      repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: asPendingActionId(UUID_2) }),
    ).rejects.toThrowError(ConflictError);

    nextQueue = [[taskRow], [makePendingRow({ status: "CONFIRMED" })], [{ id: UUID_1 }]];
    expect(
      await repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: asPendingActionId(UUID_2) }),
    ).toBe(true);

    // Additional findById, full-field create, all/trash views, cursor validation, update/softDelete/restore paths
    nextQueue = [[makeTaskRow()]];
    expect((await repo.findById(OWNER_A, asTaskId(UUID_1)))?.id).toBe(UUID_1);
    nextQueue = [[taskRow]];
    expect(
      (await repo.findById(OWNER_A, asTaskId(UUID_1), { includeDeleted: true }))?.deletedAt,
    ).not.toBeNull();
    nextQueue = [[]];
    expect(await repo.findById(OWNER_A, asTaskId(UUID_1))).toBeNull();

    nextQueue = [
      [
        makeTaskRow({
          parentTaskId: UUID_2,
          projectId: UUID_3,
          description: "Desc",
          status: "IN_PROGRESS",
          priority: "URGENT",
          dueAt: new Date("2026-12-20T12:00:00.000Z"),
          scheduledStartAt: new Date("2026-12-19T10:00:00.000Z"),
          scheduledEndAt: new Date("2026-12-19T11:00:00.000Z"),
        }),
      ],
    ];
    const fullCreated = await repo.create(OWNER_A, {
      title: "Full",
      parentTaskId: asTaskId(UUID_2),
      projectId: UUID_3 as never,
      description: "Desc",
      status: "IN_PROGRESS",
      priority: "URGENT",
      dueAt: "2026-12-20T12:00:00.000Z",
      scheduledStartAt: "2026-12-19T10:00:00.000Z",
      scheduledEndAt: "2026-12-19T11:00:00.000Z",
      nowIso: "2026-12-16T10:00:00.000Z",
    });
    expect(fullCreated.priority).toBe("URGENT");

    // List all/trash views and cursor error branches
    nextQueue = [[{ count: 0 }], []];
    expect(
      (await repo.list(OWNER_A, { view: "trash", sortBy: "createdAt", sortOrder: "asc" })).items,
    ).toEqual([]);
    await expect(repo.list(OWNER_A, { dueBefore: "not-iso" })).rejects.toThrowError(
      ValidationError,
    );

    const badCursors = [
      "null",
      JSON.stringify({
        v: 2,
        sortBy: "createdAt",
        sortOrder: "desc",
        lastSortValue: null,
        lastId: UUID_1,
      }),
      JSON.stringify({
        v: 1,
        sortBy: "createdAt",
        sortOrder: "desc",
        lastSortValue: true,
        lastId: UUID_1,
      }),
      JSON.stringify({
        v: 1,
        sortBy: "createdAt",
        sortOrder: "desc",
        lastSortValue: "2026-12-16T10:00:00.000Z",
        lastId: "bad",
      }),
      JSON.stringify({
        v: 1,
        sortBy: "createdAt",
        sortOrder: "desc",
        lastSortValue: null,
        lastId: UUID_1,
      }),
      JSON.stringify({
        v: 1,
        sortBy: "createdAt",
        sortOrder: "desc",
        lastSortValue: 5,
        lastId: UUID_1,
      }),
    ];
    for (const raw of badCursors) {
      await expect(
        repo.list(OWNER_A, { cursor: Buffer.from(raw, "utf8").toString("base64url") }),
      ).rejects.toThrowError(ValidationError);
    }
    await expect(
      repo.list(OWNER_A, {
        sortBy: "priority",
        cursor: Buffer.from(
          JSON.stringify({
            v: 1,
            sortBy: "priority",
            sortOrder: "desc",
            lastSortValue: "HIGH",
            lastId: UUID_1,
          }),
          "utf8",
        ).toString("base64url"),
      }),
    ).rejects.toThrowError(ValidationError);
    await expect(
      repo.list(OWNER_A, {
        sortBy: "title",
        cursor: Buffer.from(
          JSON.stringify({
            v: 1,
            sortBy: "title",
            sortOrder: "desc",
            lastSortValue: 1,
            lastId: UUID_1,
          }),
          "utf8",
        ).toString("base64url"),
      }),
    ).rejects.toThrowError(ValidationError);

    // Update: not found, domain validation, concurrent empty saved, and happy full update
    nextQueue = [[]];
    expect(await repo.update(OWNER_A, asTaskId(UUID_1), { title: "None" })).toBeNull();
    nextQueue = [[makeTaskRow()]];
    await expect(repo.update(OWNER_A, asTaskId(UUID_1), { title: "   " })).rejects.toThrowError(
      ValidationError,
    );
    nextQueue = [[makeTaskRow()], []];
    await expect(repo.update(OWNER_A, asTaskId(UUID_1), { title: "Race" })).rejects.toThrowError(
      ConflictError,
    );
    nextQueue = [
      [makeTaskRow()],
      [
        makeTaskRow({
          title: "Updated",
          status: "COMPLETED",
          dueAt: new Date("2026-12-21T00:00:00.000Z"),
          scheduledStartAt: new Date("2026-12-20T09:00:00.000Z"),
          scheduledEndAt: new Date("2026-12-20T10:00:00.000Z"),
          completedAt: new Date("2026-12-16T11:00:00.000Z"),
          version: 2,
        }),
      ],
    ];
    const updatedTask = await repo.update(OWNER_A, asTaskId(UUID_1), {
      title: "Updated",
      status: "COMPLETED",
      dueAt: "2026-12-21T00:00:00.000Z",
      scheduledStartAt: "2026-12-20T09:00:00.000Z",
      scheduledEndAt: "2026-12-20T10:00:00.000Z",
      updatedAt: "2026-12-16T11:00:00.000Z",
    });
    expect(updatedTask?.version).toBe(2);

    // softDelete & restore: missing, domain conflict, concurrent conflict, and happy paths
    nextQueue = [[]];
    expect(await repo.softDelete(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:05:00.000Z")).toBeNull();
    nextQueue = [[taskRow]];
    await expect(
      repo.softDelete(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:06:00.000Z"),
    ).rejects.toThrowError(ConflictError);
    nextQueue = [[makeTaskRow()], []];
    await expect(
      repo.softDelete(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:05:00.000Z"),
    ).rejects.toThrowError(ConflictError);
    nextQueue = [[makeTaskRow()], [taskRow]];
    expect(
      (await repo.softDelete(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:05:00.000Z"))?.deletedAt,
    ).not.toBeNull();

    nextQueue = [[]];
    expect(await repo.restore(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:10:00.000Z")).toBeNull();
    nextQueue = [[makeTaskRow()]];
    await expect(
      repo.restore(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:10:00.000Z"),
    ).rejects.toThrowError(ConflictError);
    nextQueue = [[taskRow], []];
    await expect(
      repo.restore(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:10:00.000Z"),
    ).rejects.toThrowError(ConflictError);
    nextQueue = [[taskRow], [makeTaskRow({ version: 3 })]];
    expect(
      (await repo.restore(OWNER_A, asTaskId(UUID_1), "2026-12-16T10:10:00.000Z"))?.version,
    ).toBe(3);

    // additional purge edge cases
    nextQueue = [[]];
    expect(
      await repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: asPendingActionId(UUID_2) }),
    ).toBe(false);
    nextQueue = [[taskRow]];
    await expect(
      repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: "   " as never }),
    ).rejects.toThrowError(ForbiddenError);
    nextQueue = [[taskRow], []];
    await expect(
      repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: asPendingActionId(UUID_2) }),
    ).rejects.toThrowError(ForbiddenError);
    nextQueue = [[taskRow], [makePendingRow({ resourceId: UUID_3, status: "CONFIRMED" })]];
    await expect(
      repo.purge(OWNER_A, asTaskId(UUID_1), { confirmedActionId: asPendingActionId(UUID_2) }),
    ).rejects.toThrowError(ForbiddenError);
  });

  it("DrizzleConversationRepository, DrizzlePendingActionRepository, and DrizzleAgentRunRepository cover branches", async () => {
    let nextQueue: unknown[][] = [];
    const { pool } = createQueuedPool(() => nextQueue.shift() ?? []);
    const bundle = createDrizzleRepositories({ pool } as never);
    const convRepo = bundle.conversationRepository as DrizzleConversationRepository;
    const pendingRepo = bundle.pendingActionRepository as DrizzlePendingActionRepository;
    const runRepo = bundle.agentRunRepository as DrizzleAgentRunRepository;

    // Conversations
    expect(await convRepo.findConversationById(OWNER_A, asConversationId("bad"))).toBeNull();
    expect(await convRepo.listMessages(OWNER_A, asConversationId("bad"))).toEqual([]);
    await expect(convRepo.listConversations(OWNER_A, { limit: 0 })).rejects.toThrowError(
      ValidationError,
    );
    await expect(
      convRepo.listMessages(OWNER_A, asConversationId(UUID_1), { limit: 0 }),
    ).rejects.toThrowError(ValidationError);
    await expect(
      convRepo.appendMessage(OWNER_A, {
        conversationId: asConversationId("bad"),
        role: "user",
        parts: [{ type: "text", text: "hi" }],
      }),
    ).rejects.toThrowError(NotFoundError);

    nextQueue = [[makeConversationRow()]];
    const conv = await convRepo.createConversation(OWNER_A, { title: "Chat" });
    expect(conv.title).toBe("Chat");

    // Deduplicated message on conflict fallback + updatedAt touch on fresh insert
    nextQueue = [[makeConversationRow()], [], [], [makeMessageRow()]];
    const deduped = await convRepo.appendMessage(OWNER_A, {
      conversationId: asConversationId(UUID_1),
      role: "user",
      parts: [{ type: "text", text: "Hello" }],
      clientRequestId: "req-1",
    });
    expect(deduped.clientRequestId).toBe("req-1");

    // Pending actions
    await expect(
      pendingRepo.create(OWNER_A, {
        actionType: "TASK_PURGE",
        resourceId: asTaskId("bad"),
        summary: "Purge",
        payload: {},
      }),
    ).rejects.toThrowError(NotFoundError);
    expect(await pendingRepo.findById(OWNER_A, asPendingActionId("bad"))).toBeNull();
    expect(await pendingRepo.markExpired(OWNER_A, asPendingActionId("bad"))).toBeNull();
    expect(
      (
        await pendingRepo.consumeAndConfirm(
          OWNER_A,
          asPendingActionId("bad"),
          "2026-12-16T10:01:00.000Z",
        )
      ).outcome,
    ).toBe("not_found");

    // Expired confirmation persists EXPIRED
    nextQueue = [
      [makePendingRow()],
      [makePendingRow({ status: "EXPIRED", resolvedAt: new Date("2026-12-16T10:15:00.000Z") })],
    ];
    const expRes = await pendingRepo.consumeAndConfirm(
      OWNER_A,
      asPendingActionId(UUID_2),
      "2026-12-16T10:15:00.000Z",
    );
    expect(expRes.outcome).toBe("expired");

    // markExpired returns existing EXPIRED idempotently, null for CONFIRMED
    nextQueue = [
      [makePendingRow({ status: "EXPIRED", resolvedAt: new Date("2026-12-16T10:15:00.000Z") })],
    ];
    expect((await pendingRepo.markExpired(OWNER_A, asPendingActionId(UUID_2)))?.status).toBe(
      "EXPIRED",
    );
    nextQueue = [
      [makePendingRow({ status: "CONFIRMED", resolvedAt: new Date("2026-12-16T10:02:00.000Z") })],
    ];
    expect(await pendingRepo.markExpired(OWNER_A, asPendingActionId(UUID_2))).toBeNull();

    // Additional ConversationRepository happy/error paths
    await expect(
      convRepo.createConversation(OWNER_A, { nowIso: "invalid-iso" }),
    ).rejects.toThrowError(ValidationError);
    nextQueue = [[makeConversationRow()]];
    expect((await convRepo.findConversationById(OWNER_A, asConversationId(UUID_1)))?.id).toBe(
      UUID_1,
    );
    nextQueue = [[]];
    expect(await convRepo.findConversationById(OWNER_A, asConversationId(UUID_1))).toBeNull();

    for (const badConvCursor of [
      "bad-b64",
      Buffer.from("null", "utf8").toString("base64url"),
      Buffer.from(
        JSON.stringify({ v: 2, lastUpdatedAt: "2026-12-16T10:00:00.000Z", lastId: UUID_1 }),
        "utf8",
      ).toString("base64url"),
      Buffer.from(
        JSON.stringify({ v: 1, lastUpdatedAt: "2026-12-16T10:00:00.000Z", lastId: "bad" }),
        "utf8",
      ).toString("base64url"),
    ]) {
      await expect(
        convRepo.listConversations(OWNER_A, { cursor: badConvCursor }),
      ).rejects.toThrowError(ValidationError);
    }

    const validConvCursor = Buffer.from(
      JSON.stringify({ v: 1, lastUpdatedAt: "2026-12-16T10:00:00.000Z", lastId: UUID_1 }),
      "utf8",
    ).toString("base64url");
    nextQueue = [[{ count: 2 }], [makeConversationRow(), makeConversationRow({ id: UUID_2 })]];
    const convPage = await convRepo.listConversations(OWNER_A, {
      limit: 1,
      cursor: validConvCursor,
    });
    expect(convPage.totalCount).toBe(2);
    expect(convPage.nextCursor).not.toBeNull();

    await expect(
      convRepo.appendMessage(OWNER_A, {
        conversationId: asConversationId(UUID_1),
        role: "user",
        parts: [],
      }),
    ).rejects.toThrowError(ValidationError);
    nextQueue = [[]];
    await expect(
      convRepo.appendMessage(OWNER_A, {
        conversationId: asConversationId(UUID_1),
        role: "user",
        parts: [{ type: "text", text: "Hello" }],
      }),
    ).rejects.toThrowError(NotFoundError);
    nextQueue = [[makeConversationRow()], [makeMessageRow()]];
    const existingDedup = await convRepo.appendMessage(OWNER_A, {
      conversationId: asConversationId(UUID_1),
      role: "user",
      parts: [{ type: "text", text: "Hello" }],
      clientRequestId: "req-1",
    });
    expect(existingDedup.id).toBe(UUID_2);
    nextQueue = [
      [makeConversationRow()],
      [],
      [makeMessageRow({ createdAt: new Date("2026-12-16T10:05:00.000Z") })],
      [],
    ];
    const freshMsg = await convRepo.appendMessage(OWNER_A, {
      conversationId: asConversationId(UUID_1),
      role: "user",
      parts: [{ type: "text", text: "Fresh" }],
      clientRequestId: "req-2",
      nowIso: "2026-12-16T10:05:00.000Z",
    });
    expect(freshMsg.id).toBe(UUID_2);
    nextQueue = [[]];
    expect(await convRepo.listMessages(OWNER_A, asConversationId(UUID_1))).toEqual([]);
    nextQueue = [[makeConversationRow()], [makeMessageRow(), makeMessageRow({ id: UUID_3 })]];
    expect(
      await convRepo.listMessages(OWNER_A, asConversationId(UUID_1), { limit: 5 }),
    ).toHaveLength(2);

    // Additional PendingActionRepository paths
    await expect(
      pendingRepo.create(OWNER_A, {
        actionType: "TASK_PURGE",
        resourceId: asTaskId(UUID_1),
        conversationId: asConversationId("bad"),
        summary: "Purge",
        payload: {},
      }),
    ).rejects.toThrowError(NotFoundError);
    await expect(
      pendingRepo.create(OWNER_A, {
        actionType: "TASK_PURGE",
        resourceId: asTaskId(UUID_1),
        summary: "   ",
        payload: {},
      }),
    ).rejects.toThrowError(ValidationError);
    nextQueue = [[]];
    await expect(
      pendingRepo.create(OWNER_A, {
        actionType: "TASK_PURGE",
        resourceId: asTaskId(UUID_1),
        summary: "Purge",
        payload: {},
      }),
    ).rejects.toThrowError(NotFoundError);
    nextQueue = [[makeTaskRow()], []];
    await expect(
      pendingRepo.create(OWNER_A, {
        actionType: "TASK_PURGE",
        resourceId: asTaskId(UUID_1),
        conversationId: asConversationId(UUID_1),
        summary: "Purge",
        payload: {},
      }),
    ).rejects.toThrowError(NotFoundError);
    nextQueue = [
      [makeTaskRow()],
      [makeConversationRow()],
      [makePendingRow({ conversationId: UUID_1 })],
    ];
    const createdPending = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_PURGE",
      resourceId: asTaskId(UUID_1),
      conversationId: asConversationId(UUID_1),
      summary: "Purge",
      payload: {},
    });
    expect(createdPending.conversationId).toBe(UUID_1);

    nextQueue = [[makePendingRow()]];
    expect((await pendingRepo.findById(OWNER_A, asPendingActionId(UUID_2)))?.status).toBe(
      "PENDING",
    );
    await expect(
      pendingRepo.consumeAndConfirm(OWNER_A, asPendingActionId(UUID_2), "bad-iso"),
    ).rejects.toThrowError(ValidationError);
    nextQueue = [[]];
    expect(
      (
        await pendingRepo.consumeAndConfirm(
          OWNER_A,
          asPendingActionId(UUID_2),
          "2026-12-16T10:02:00.000Z",
        )
      ).outcome,
    ).toBe("not_found");
    nextQueue = [
      [makePendingRow({ status: "CONFIRMED", resolvedAt: new Date("2026-12-16T10:01:00.000Z") })],
    ];
    expect(
      (
        await pendingRepo.consumeAndConfirm(
          OWNER_A,
          asPendingActionId(UUID_2),
          "2026-12-16T10:02:00.000Z",
        )
      ).outcome,
    ).toBe("already_resolved");
    nextQueue = [
      [makePendingRow()],
      [makePendingRow({ status: "CONFIRMED", resolvedAt: new Date("2026-12-16T10:02:00.000Z") })],
    ];
    expect(
      (
        await pendingRepo.consumeAndConfirm(
          OWNER_A,
          asPendingActionId(UUID_2),
          "2026-12-16T10:02:00.000Z",
        )
      ).outcome,
    ).toBe("confirmed");
    nextQueue = [
      [makePendingRow()],
      [makePendingRow({ status: "CANCELLED", resolvedAt: new Date("2026-12-16T10:02:00.000Z") })],
    ];
    expect(
      (await pendingRepo.cancel(OWNER_A, asPendingActionId(UUID_2), "2026-12-16T10:02:00.000Z"))
        .outcome,
    ).toBe("cancelled");
    nextQueue = [[]];
    expect(await pendingRepo.markExpired(OWNER_A, asPendingActionId(UUID_2))).toBeNull();
    nextQueue = [[makePendingRow()]];
    await expect(
      pendingRepo.markExpired(OWNER_A, asPendingActionId(UUID_2), "bad-iso"),
    ).rejects.toThrowError(ValidationError);
    nextQueue = [
      [makePendingRow()],
      [makePendingRow({ status: "EXPIRED", resolvedAt: new Date("2026-12-16T10:15:00.000Z") })],
    ];
    expect(
      (
        await pendingRepo.markExpired(
          OWNER_A,
          asPendingActionId(UUID_2),
          "2026-12-16T10:15:00.000Z",
        )
      )?.status,
    ).toBe("EXPIRED");

    // Agent runs & tool executions redact secrets + updateRun + listToolExecutionsByRun
    await expect(
      runRepo.createRun(OWNER_A, { conversationId: asConversationId("bad"), requestId: "r" }),
    ).rejects.toThrowError(NotFoundError);
    await expect(
      runRepo.createRun(OWNER_A, { conversationId: asConversationId(UUID_1), requestId: "   " }),
    ).rejects.toThrowError(ValidationError);
    nextQueue = [[]];
    await expect(
      runRepo.createRun(OWNER_A, { conversationId: asConversationId(UUID_1), requestId: "req-1" }),
    ).rejects.toThrowError(NotFoundError);
    nextQueue = [[makeConversationRow()], [makeRunRow()]];
    const createdRun = await runRepo.createRun(OWNER_A, {
      conversationId: asConversationId(UUID_1),
      requestId: "req-1",
    });
    expect(createdRun.status).toBe("RUNNING");

    expect(await runRepo.findRunById(OWNER_A, asAgentRunId("bad"))).toBeNull();
    nextQueue = [[makeRunRow()]];
    expect((await runRepo.findRunById(OWNER_A, asAgentRunId(UUID_2)))?.id).toBe(UUID_2);

    expect(
      await runRepo.updateRun(OWNER_A, asAgentRunId("bad"), { status: "COMPLETED" }),
    ).toBeNull();
    nextQueue = [[]];
    expect(
      await runRepo.updateRun(OWNER_A, asAgentRunId(UUID_2), { status: "COMPLETED" }),
    ).toBeNull();
    nextQueue = [
      [makeRunRow({ status: "COMPLETED", completedAt: new Date("2026-12-16T10:02:00.000Z") })],
    ];
    await expect(
      runRepo.updateRun(OWNER_A, asAgentRunId(UUID_2), { status: "FAILED" }),
    ).rejects.toThrowError(ConflictError);
    nextQueue = [
      [makeRunRow()],
      [
        makeRunRow({
          status: "COMPLETED",
          stepCount: 2,
          completedAt: new Date("2026-12-16T10:02:00.000Z"),
          usageSummary: { totalTokens: 10 },
        }),
      ],
    ];
    const completedRun = await runRepo.updateRun(OWNER_A, asAgentRunId(UUID_2), {
      status: "COMPLETED",
      stepCount: 2,
      completedAt: "2026-12-16T10:02:00.000Z",
      usageSummary: { totalTokens: 10 },
    });
    expect(completedRun?.status).toBe("COMPLETED");

    expect(await runRepo.listToolExecutionsByRun(OWNER_A, asAgentRunId("bad"))).toEqual([]);
    nextQueue = [[]];
    expect(await runRepo.listToolExecutionsByRun(OWNER_A, asAgentRunId(UUID_2))).toEqual([]);
    nextQueue = [
      [makeRunRow()],
      [makeTraceRow({ resultSummary: null }), makeTraceRow({ id: randomUUID(), stepIndex: 2 })],
    ];
    expect(await runRepo.listToolExecutionsByRun(OWNER_A, asAgentRunId(UUID_2))).toHaveLength(2);

    await expect(
      runRepo.recordToolExecution(OWNER_A, {
        runId: asAgentRunId("bad"),
        agentId: "a",
        agentVersion: "1",
        toolId: "t",
        toolVersion: "1",
        stepIndex: 0,
        status: "STARTED",
        redactedArgsSummary: {},
      }),
    ).rejects.toThrowError(NotFoundError);
    await expect(
      runRepo.recordToolExecution(OWNER_A, {
        runId: asAgentRunId(UUID_2),
        agentId: "a",
        agentVersion: "1",
        toolId: "t",
        toolVersion: "1",
        stepIndex: -1,
        status: "STARTED",
        redactedArgsSummary: {},
      }),
    ).rejects.toThrowError(ValidationError);
    nextQueue = [[]];
    await expect(
      runRepo.recordToolExecution(OWNER_A, {
        runId: asAgentRunId(UUID_2),
        agentId: "a",
        agentVersion: "1",
        toolId: "t",
        toolVersion: "1",
        stepIndex: 0,
        status: "STARTED",
        redactedArgsSummary: {},
      }),
    ).rejects.toThrowError(NotFoundError);

    nextQueue = [
      [makeRunRow()],
      [
        makeTraceRow({
          id: randomUUID(),
          redactedArgsSummary: { password: "[REDACTED]", title: "Safe" },
          resultSummary: { ok: true },
        }),
      ],
    ];
    const trace = await runRepo.recordToolExecution(OWNER_A, {
      runId: asAgentRunId(UUID_2),
      agentId: "task-agent",
      agentVersion: "1.0.0",
      toolId: "createTask",
      toolVersion: "1.0.0",
      stepIndex: 1,
      status: "COMPLETED",
      redactedArgsSummary: { password: "leaked", title: "Safe" },
      resultSummary: { token: "tok", ok: true },
    });
    expect(trace.redactedArgsSummary.password).toBe("[REDACTED]");
  });
});
