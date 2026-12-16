import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { asOwnerId } from "@/domain/ids";
import { ConflictError } from "@/infrastructure/errors";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { createConfirmationService } from "@/services/confirmation-service";
import { createConversationService } from "@/services/conversation-service";
import { createTaskService } from "@/services/task-service";
import {
  createDrizzleRepositories,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";

const OWNER_A = asOwnerId("owner-a");

function makeCtx(reqId: string) {
  return {
    ownerId: OWNER_A,
    source: "synthetic_test" as const,
    identity: { ownerId: OWNER_A, source: "synthetic_test" as const, isSynthetic: true },
    requestId: reqId,
    timezone: "UTC",
  };
}

describe("WP-2H Deterministic Parallel Concurrency & Single-Use Race Safety", () => {
  it("resolves parallel expectedVersion races on update, complete, and reopen with exactly one winner and 409 CONFLICT for losers", async () => {
    const store = new InMemoryStore();
    const uow = new InMemoryUnitOfWork(store);
    const taskRepo = new InMemoryTaskRepository(store);
    const clock = { nowIso: () => "2026-12-17T00:00:00.000Z" };
    const taskService = createTaskService({ taskRepository: taskRepo, unitOfWork: uow, clock });

    // 1. Concurrent update race with expectedVersion = 1
    const created = await taskService.create(makeCtx("race-create-1"), { title: "Race target" });
    const [u1, u2] = await Promise.allSettled([
      taskService.update(
        makeCtx("race-upd-1"),
        created.id,
        { title: "Writer 1" },
        { expectedVersion: created.version },
      ),
      taskService.update(
        makeCtx("race-upd-2"),
        created.id,
        { title: "Writer 2" },
        { expectedVersion: created.version },
      ),
    ]);

    const updFulfilled = [u1, u2].filter((r) => r.status === "fulfilled");
    const updRejected = [u1, u2].filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(updFulfilled).toHaveLength(1);
    expect(updRejected).toHaveLength(1);
    expect(updRejected[0]?.reason).toBeInstanceOf(ConflictError);

    const afterUpdate = await taskService.getById(makeCtx("race-check-1"), created.id);
    expect(afterUpdate.version).toBe(2);

    // 2. Concurrent complete race with expectedVersion = 2
    const [c1, c2] = await Promise.allSettled([
      taskService.complete(makeCtx("race-comp-1"), created.id, {
        expectedVersion: afterUpdate.version,
      }),
      taskService.complete(makeCtx("race-comp-2"), created.id, {
        expectedVersion: afterUpdate.version,
      }),
    ]);
    const compFulfilled = [c1, c2].filter((r) => r.status === "fulfilled");
    const compRejected = [c1, c2].filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(compFulfilled).toHaveLength(1);
    expect(compRejected).toHaveLength(1);
    expect(compRejected[0]?.reason).toBeInstanceOf(ConflictError);

    const afterComplete = await taskService.getById(makeCtx("race-check-2"), created.id);
    expect(afterComplete.status).toBe("COMPLETED");
    expect(afterComplete.version).toBe(3);

    // 3. Concurrent reopen race with expectedVersion = 3
    const [r1, r2] = await Promise.allSettled([
      taskService.reopen(makeCtx("race-reopen-1"), created.id, {
        expectedVersion: afterComplete.version,
      }),
      taskService.reopen(makeCtx("race-reopen-2"), created.id, {
        expectedVersion: afterComplete.version,
      }),
    ]);
    const reopenFulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const reopenRejected = [r1, r2].filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(reopenFulfilled).toHaveLength(1);
    expect(reopenRejected).toHaveLength(1);
    expect(reopenRejected[0]?.reason).toBeInstanceOf(ConflictError);

    const afterReopen = await taskService.getById(makeCtx("race-check-3"), created.id);
    expect(afterReopen.status).toBe("TODO");
    expect(afterReopen.version).toBe(4);
  });

  it("enforces single-use PendingAction consumption under simultaneous confirm/confirm and confirm/cancel races", async () => {
    const store = new InMemoryStore();
    const uow = new InMemoryUnitOfWork(store);
    const taskRepo = new InMemoryTaskRepository(store);
    const pendingRepo = new InMemoryPendingActionRepository(store);
    const clock = { nowIso: () => "2026-12-17T00:00:00.000Z" };

    const taskService = createTaskService({ taskRepository: taskRepo, unitOfWork: uow, clock });
    const confirmationService = createConfirmationService({
      pendingActionRepository: pendingRepo,
      taskRepository: taskRepo,
      unitOfWork: uow,
      clock,
    });

    const t1 = await taskService.create(makeCtx("pa-race-1"), { title: "Delete once" });
    const a1 = await confirmationService.createPendingAction(makeCtx("pa-act-1"), {
      actionType: "TASK_DELETE",
      resourceId: t1.id,
    });

    // Simultaneous confirm vs confirm
    const [cc1, cc2] = await Promise.allSettled([
      confirmationService.confirm(makeCtx("pa-win-1"), a1.id),
      confirmationService.confirm(makeCtx("pa-lose-1"), a1.id),
    ]);
    expect([cc1, cc2].filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const ccLosers = [cc1, cc2].filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ccLosers).toHaveLength(1);
    expect(ccLosers[0]?.reason).toBeInstanceOf(ConflictError);

    // Simultaneous confirm vs cancel on a second pending action
    const t2 = await taskService.create(makeCtx("pa-race-2"), { title: "Confirm vs cancel" });
    const a2 = await confirmationService.createPendingAction(makeCtx("pa-act-2"), {
      actionType: "TASK_DELETE",
      resourceId: t2.id,
    });
    const [cv1, cv2] = await Promise.allSettled([
      confirmationService.confirm(makeCtx("pa-cv-1"), a2.id),
      confirmationService.cancel(makeCtx("pa-cv-2"), a2.id),
    ]);
    expect([cv1, cv2].filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const cvLosers = [cv1, cv2].filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(cvLosers).toHaveLength(1);
    expect(cvLosers[0]?.reason).toBeInstanceOf(ConflictError);
  });

  it("enforces idempotent clientRequestId under parallel appendMessage and Drizzle ON CONFLICT fallback", async () => {
    const store = new InMemoryStore();
    const uow = new InMemoryUnitOfWork(store);
    const convRepo = new InMemoryConversationRepository(store);
    let nowIso = "2026-12-17T00:00:00.000Z";
    const convService = createConversationService({
      conversationRepository: convRepo,
      unitOfWork: uow,
      clock: { nowIso: () => nowIso },
    });

    const conv = await convService.createConversation(makeCtx("idem-c"), { title: "Idem chat" });
    nowIso = "2026-12-17T00:05:00.000Z";
    const [m1, m2] = await Promise.all([
      convService.appendMessage(makeCtx("idem-1"), {
        conversationId: conv.id,
        role: "user",
        parts: [{ type: "text", text: "Retryable prompt" }],
        clientRequestId: "shared-req-1",
      }),
      convService.appendMessage(makeCtx("idem-2"), {
        conversationId: conv.id,
        role: "user",
        parts: [{ type: "text", text: "Retryable prompt" }],
        clientRequestId: "shared-req-1",
      }),
    ]);
    expect(m1.id).toBe(m2.id);
    const history = await convService.getById(makeCtx("idem-read"), conv.id);
    expect(history.messages).toHaveLength(1);
    expect(history.conversation.updatedAt).toBe("2026-12-17T00:05:00.000Z");

    // Verify DrizzleConversationRepository ON CONFLICT DO NOTHING race fallback when insert returns empty
    const convUuid = randomUUID();
    const msgUuid = randomUUID();
    const t0 = new Date("2026-12-17T00:00:00.000Z");
    const convRow = {
      id: convUuid,
      ownerId: OWNER_A,
      title: "Idem chat",
      createdAt: t0,
      updatedAt: t0,
    };
    const msgRow = {
      id: msgUuid,
      conversationId: convUuid,
      ownerId: OWNER_A,
      role: "user",
      parts: [{ type: "text", text: "Race msg" }],
      partsSchemaVersion: 1,
      clientRequestId: "race-client-id",
      createdAt: t0,
    };

    const queue = [
      [convRow], // SELECT FOR UPDATE conversation
      [], // initial pre-check miss
      [], // INSERT ... ON CONFLICT DO NOTHING RETURNING -> empty (concurrent winner inserted!)
      [msgRow], // fallback SELECT returns winner's row
    ];
    const poolClient: PostgresPoolClientLike = {
      async query(sqlOrConfig: unknown) {
        const isObj = typeof sqlOrConfig === "object" && sqlOrConfig !== null;
        const text = isObj ? String((sqlOrConfig as { text: string }).text) : String(sqlOrConfig);
        const upper = text.trim().toUpperCase();
        if (
          upper === "BEGIN" ||
          upper === "COMMIT" ||
          upper === "ROLLBACK" ||
          upper.startsWith("SET LOCAL") ||
          upper.startsWith("SELECT SET_CONFIG")
        ) {
          return { command: upper, rowCount: 0, oid: 0, fields: [], rows: [] } as never;
        }
        const rows = queue.shift() ?? [];
        const arrRows =
          (sqlOrConfig as { rowMode?: string })?.rowMode === "array"
            ? rows.map((r) => Object.values(r))
            : rows;
        return {
          command: "SELECT",
          rowCount: arrRows.length,
          oid: 0,
          fields: [],
          rows: arrRows,
        } as never;
      },
      release() {},
    };
    const pool: PostgresPoolLike = {
      async connect() {
        return poolClient;
      },
      async end() {},
      on() {
        return pool;
      },
    };
    const drizzleBundle = createDrizzleRepositories({ pool } as never);
    const deduped = await drizzleBundle.conversationRepository.appendMessage(OWNER_A, {
      conversationId: convUuid as never,
      role: "user",
      parts: [{ type: "text", text: "Race msg" }],
      clientRequestId: "race-client-id",
    });
    expect(deduped.id).toBe(msgUuid);
  });
});
