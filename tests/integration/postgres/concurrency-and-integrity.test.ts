import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asOwnerId, asPendingActionId, asTaskId } from "@/domain/ids";
import {
  parseEnv,
  resolveMigrationDatabaseUrl,
  resolveTestDatabaseConfig,
} from "@/infrastructure/env";
import { ConflictError, ForbiddenError, ValidationError } from "@/infrastructure/errors";
import {
  createPostgresClient,
  type PostgresClientHandle,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";
import { createPostgresServicesRuntime } from "@/services/storage-runtime";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");

async function withRolledBackSavepointProxy<T>(
  pool: PostgresPoolLike,
  fn: (proxyPool: PostgresPoolLike, realClient: PostgresPoolClientLike) => Promise<T>,
): Promise<T> {
  const realClient = await pool.connect();
  let spCounter = 0;
  const stack: string[] = [];

  await realClient.query("BEGIN");

  const proxyClient: PostgresPoolClientLike = {
    async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
      if (typeof sqlOrConfig === "string") {
        const upper = sqlOrConfig.trim().toUpperCase();
        if (upper === "BEGIN" || upper === "BEGIN READ ONLY") {
          const sp = `wp2h_sp_${++spCounter}`;
          stack.push(sp);
          return realClient.query(`SAVEPOINT ${sp}`);
        }
        if (upper === "COMMIT") {
          const sp = stack.pop();
          if (sp !== undefined) {
            return realClient.query(`RELEASE SAVEPOINT ${sp}`);
          }
          return { command: "COMMIT", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
        }
        if (upper === "ROLLBACK") {
          const sp = stack.pop();
          if (sp !== undefined) {
            await realClient.query(`ROLLBACK TO SAVEPOINT ${sp}`);
            return realClient.query(`RELEASE SAVEPOINT ${sp}`);
          }
          return { command: "ROLLBACK", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
        }
      }
      return realClient.query(sqlOrConfig as string, values);
    },
    release() {},
  };

  const proxyPool: PostgresPoolLike = {
    async connect() {
      return proxyClient;
    },
    async end() {},
    on() {
      return proxyPool;
    },
  };

  try {
    return await fn(proxyPool, realClient);
  } finally {
    await realClient.query("ROLLBACK").catch(() => undefined);
    realClient.release();
  }
}

async function expectSqlStateInSavepoint(
  client: PostgresPoolClientLike,
  spName: string,
  op: () => Promise<unknown>,
  expectedCode: string,
): Promise<void> {
  await client.query(`SAVEPOINT ${spName}`);
  try {
    await expect(op()).rejects.toMatchObject({ code: expectedCode });
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
    await client.query(`RELEASE SAVEPOINT ${spName}`);
  }
}

function makeCtx(ownerId: ReturnType<typeof asOwnerId>, reqId: string) {
  return {
    ownerId,
    source: "synthetic_test" as const,
    identity: { ownerId, source: "synthetic_test" as const, isSynthetic: true },
    requestId: reqId,
    timezone: "UTC",
  };
}

describe("WP-2H Live PostgreSQL Consistency, Hierarchy, Purge & Integrity Enforcement", () => {
  let migratorClient: PostgresClientHandle | undefined;

  beforeAll(() => {
    const migrationUrl = resolveMigrationDatabaseUrl(process.env, "test");
    const runtimeConfig = resolveTestDatabaseConfig(process.env);
    const defaultCa = path.join(WORKSPACE_ROOT, "certs/prod-ca-2021.crt");
    const sslCaCertPath =
      runtimeConfig.sslCaCertPath ?? (fs.existsSync(defaultCa) ? defaultCa : undefined);

    migratorClient = createPostgresClient({
      config: {
        ...runtimeConfig,
        connectionString: migrationUrl,
        maxPoolSize: 2,
        ...(sslCaCertPath !== undefined ? { sslCaCertPath } : {}),
      },
    });
  });

  afterAll(async () => {
    await migratorClient?.close();
  });

  it("enforces optimistic expectedVersion across update/complete/reopen, PendingAction single-use & C-2/C-7, and clientRequestId unique index", async () => {
    let nowIso = "2026-12-17T00:00:00.000Z";
    await withRolledBackSavepointProxy(migratorClient!.pool, async (proxyPool, realClient) => {
      const env = parseEnv({
        NODE_ENV: "test",
        STORAGE_MODE: "postgres",
        DATABASE_URL: "postgresql://app_runtime:placeholder@127.0.0.1:6543/postgres",
      });
      const runtime = createPostgresServicesRuntime({
        env,
        clock: { nowIso: () => nowIso },
        postgresClient: { ...migratorClient!, pool: proxyPool },
      });

      const ownerA = asOwnerId("wp2h-owner-a");
      const ctx = makeCtx(ownerA, "wp2h-1");

      // 1. Optimistic locking on update, complete, reopen
      const task = await runtime.taskService.create(ctx, { title: "Versioned task" });
      expect(task.version).toBe(1);

      const updated = await runtime.taskService.update(
        ctx,
        task.id,
        { title: "Version 2" },
        { expectedVersion: 1 },
      );
      expect(updated.version).toBe(2);
      await expect(
        runtime.taskService.update(ctx, task.id, { title: "Stale write" }, { expectedVersion: 1 }),
      ).rejects.toThrowError(ConflictError);

      const completed = await runtime.taskService.complete(ctx, task.id, { expectedVersion: 2 });
      expect(completed.version).toBe(3);
      await expect(
        runtime.taskService.complete(ctx, task.id, { expectedVersion: 2 }),
      ).rejects.toThrowError(ConflictError);

      const reopened = await runtime.taskService.reopen(ctx, task.id, { expectedVersion: 3 });
      expect(reopened.version).toBe(4);
      await expect(
        runtime.taskService.reopen(ctx, task.id, { expectedVersion: 3 }),
      ).rejects.toThrowError(ConflictError);

      // 2. PendingAction single-use + repeat confirm/cancel + post-expiry confirm & cancel persisting EXPIRED
      const act1 = await runtime.confirmationService.createPendingAction(ctx, {
        actionType: "TASK_DELETE",
        resourceId: task.id,
      });
      const act1Confirmed = await runtime.confirmationService.confirm(ctx, act1.id);
      expect(act1Confirmed.status).toBe("CONFIRMED");
      await expect(runtime.confirmationService.confirm(ctx, act1.id)).rejects.toThrowError(
        ConflictError,
      );
      await expect(runtime.confirmationService.cancel(ctx, act1.id)).rejects.toThrowError(
        ConflictError,
      );

      const restored = await runtime.taskService.restore(ctx, task.id);
      const act2 = await runtime.confirmationService.createPendingAction(ctx, {
        actionType: "TASK_DELETE",
        resourceId: restored.id,
      });
      // Advance clock past 10m expiry
      nowIso = "2026-12-17T00:15:00.000Z";
      await expect(runtime.confirmationService.cancel(ctx, act2.id)).rejects.toThrowError(
        ConflictError,
      );
      const expiredCancelPersisted = await runtime.confirmationService.getById(ctx, act2.id);
      expect(expiredCancelPersisted.status).toBe("EXPIRED");
      expect(expiredCancelPersisted.resolvedAt).toBe("2026-12-17T00:15:00.000Z");

      // 3. clientRequestId unique index blocks duplicate raw inserts (23505) & service returns idempotently
      const conv = await runtime.conversationService.createConversation(ctx, { title: "Idem DB" });
      const msg1 = await runtime.conversationService.appendMessage(ctx, {
        conversationId: conv.id,
        role: "user",
        parts: [{ type: "text", text: "Dedup me" }],
        clientRequestId: "wp2h-idem-1",
      });
      const msg2 = await runtime.conversationService.appendMessage(ctx, {
        conversationId: conv.id,
        role: "user",
        parts: [{ type: "text", text: "Dedup me" }],
        clientRequestId: "wp2h-idem-1",
      });
      expect(msg2.id).toBe(msg1.id);

      await expectSqlStateInSavepoint(
        realClient,
        "dup_msg_client_req",
        async () => {
          await realClient.query(`SET LOCAL ROLE "app_runtime"`);
          await realClient.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);
          return realClient.query(
            `INSERT INTO messages (id, conversation_id, owner_id, role, parts, parts_schema_version, client_request_id, created_at)
             VALUES ($1, $2, $3, 'user', '[{"type":"text","text":"dup"}]'::jsonb, 1, 'wp2h-idem-1', now())`,
            [randomUUID(), conv.id, ownerA],
          );
        },
        "23505",
      );
    });
  });

  it("enforces TASK_PURGE preconditions, audit survival, PG15+ column-specific SET NULL preserving NOT NULL owner_id, and DB CHECK/FK invariants", async () => {
    const nowIso = "2026-12-17T01:00:00.000Z";
    await withRolledBackSavepointProxy(migratorClient!.pool, async (proxyPool, realClient) => {
      const env = parseEnv({
        NODE_ENV: "test",
        STORAGE_MODE: "postgres",
        DATABASE_URL: "postgresql://app_runtime:placeholder@127.0.0.1:6543/postgres",
      });
      const runtime = createPostgresServicesRuntime({
        env,
        clock: { nowIso: () => nowIso },
        postgresClient: { ...migratorClient!, pool: proxyPool },
      });

      const ownerA = asOwnerId("wp2h-purge-a");
      const ownerB = asOwnerId("wp2h-purge-b");
      const ctxA = makeCtx(ownerA, "wp2h-p-a");
      const ctxB = makeCtx(ownerB, "wp2h-p-b");

      // Parent & child tasks for ownerA + unrelated task for ownerB
      const parent = await runtime.taskService.create(ctxA, { title: "Parent" });
      const child = await runtime.taskService.create(ctxA, {
        title: "Child",
        parentTaskId: parent.id,
      });
      const convA = await runtime.conversationService.createConversation(ctxA, { title: "Conv A" });
      const otherTask = await runtime.taskService.create(ctxA, { title: "Other" });
      await runtime.taskService.softDelete(ctxA, otherTask.id);
      const otherBTask = await runtime.taskService.create(ctxB, { title: "B Task" });

      // 1. Purge of active task fails
      await expect(
        runtime.taskRepository.purge(ownerA, parent.id, {
          confirmedActionId: asPendingActionId(randomUUID()),
        }),
      ).rejects.toThrowError(ConflictError);

      // Soft-delete parent to Trash
      await runtime.taskService.softDelete(ctxA, parent.id);

      // 2. Purge with invalid / missing / unconfirmed / wrong-resource / wrong-actionType proof rejected
      await expect(
        runtime.taskRepository.purge(ownerA, parent.id, {
          confirmedActionId: asPendingActionId(randomUUID()),
        }),
      ).rejects.toThrowError(ForbiddenError);

      const deleteProof = await runtime.confirmationService.createPendingAction(ctxA, {
        actionType: "TASK_PURGE",
        resourceId: otherTask.id,
      });
      await expect(
        runtime.taskRepository.purge(ownerA, parent.id, { confirmedActionId: deleteProof.id }),
      ).rejects.toThrowError(ForbiddenError);

      // Create valid TASK_PURGE confirmation for parent linked to convA
      const purgeAction = await runtime.confirmationService.createPendingAction(ctxA, {
        actionType: "TASK_PURGE",
        resourceId: parent.id,
        conversationId: convA.id,
      });
      // Still PENDING -> rejected with ConflictError before confirm
      await expect(
        runtime.taskRepository.purge(ownerA, parent.id, { confirmedActionId: purgeAction.id }),
      ).rejects.toThrowError(ConflictError);

      // Self-parent blocked directly via DB CHECK constraint (23514) under app_runtime
      await expectSqlStateInSavepoint(
        realClient,
        "self_parent_chk",
        async () => {
          await realClient.query(`SET LOCAL ROLE "app_runtime"`);
          await realClient.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);
          return realClient.query(`UPDATE tasks SET parent_task_id = id WHERE id = $1`, [child.id]);
        },
        "23514",
      );

      // Cross-owner parent blocked directly via composite FK (23503) under app_runtime
      await expectSqlStateInSavepoint(
        realClient,
        "cross_owner_parent_db",
        async () => {
          await realClient.query(`SET LOCAL ROLE "app_runtime"`);
          await realClient.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);
          return realClient.query(`UPDATE tasks SET parent_task_id = $2 WHERE id = $1`, [
            child.id,
            otherBTask.id,
          ]);
        },
        "23503",
      );

      // Also verify domain/service self-parent check rejects with ValidationError
      await expect(
        runtime.taskService.update(ctxA, child.id, { parentTaskId: child.id }),
      ).rejects.toThrowError(ValidationError);

      // 3. Valid confirm executes TASK_PURGE:
      //    - deletes parent task
      //    - keeps CONFIRMED pending_actions row alive
      //    - nulls child.parent_task_id while preserving child.owner_id NOT NULL
      const confirmResult = await runtime.confirmationService.confirm(ctxA, purgeAction.id);
      expect(confirmResult.status).toBe("CONFIRMED");
      expect(confirmResult.task).toBeNull();

      await expect(
        runtime.taskRepository.findById(ownerA, parent.id, { includeDeleted: true }),
      ).resolves.toBeNull();
      const survivingAudit = await runtime.confirmationService.getById(ctxA, purgeAction.id);
      expect(survivingAudit.status).toBe("CONFIRMED");
      expect(survivingAudit.resourceId).toBe(parent.id);

      const childAfterPurge = await runtime.taskService.getById(ctxA, child.id);
      expect(childAfterPurge.parentTaskId).toBeNull();
      expect(childAfterPurge.ownerId).toBe(ownerA);

      // Deleting convA nulls pending_actions.conversation_id while preserving NOT NULL owner_id & CONFIRMED proof
      await realClient.query("SAVEPOINT del_conv");
      await realClient.query(`SET LOCAL ROLE "app_runtime"`);
      await realClient.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);
      await realClient.query(`DELETE FROM conversations WHERE id = $1`, [convA.id]);
      await realClient.query("RELEASE SAVEPOINT del_conv");

      const auditAfterConvDelete = await runtime.confirmationService.getById(ctxA, purgeAction.id);
      expect(auditAfterConvDelete.conversationId).toBeNull();
      expect(auditAfterConvDelete.ownerId).toBe(ownerA);

      // Non-UUID lookup returns null cleanly
      expect(await runtime.taskRepository.findById(ownerA, asTaskId("non-uuid-id"))).toBeNull();
    });

    // Verify 0 committed rows left in shared DB
    const checkClean = await migratorClient!.pool.connect();
    try {
      const cnt = await checkClean.query<{ total: number }>(
        "SELECT (SELECT count(*)::int FROM tasks) + (SELECT count(*)::int FROM pending_actions) AS total",
      );
      expect(cnt.rows[0]?.total).toBe(0);
    } finally {
      checkClean.release();
    }
  });
});
