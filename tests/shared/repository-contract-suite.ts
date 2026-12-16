import { expect, it } from "vitest";
import {
  asAgentRunId,
  asConversationId,
  asOwnerId,
  asPendingActionId,
  asProjectId,
  asTaskId,
} from "@/domain/ids";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/infrastructure/errors";
import type { AgentRunRepository } from "@/repositories/agent-run-repository";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import type { PendingActionRepository } from "@/repositories/pending-action-repository";
import type { TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";

export interface RepositoryParityContext {
  readonly taskRepository: TaskRepository;
  readonly conversationRepository: ConversationRepository;
  readonly pendingActionRepository: PendingActionRepository;
  readonly agentRunRepository: AgentRunRepository;
  readonly unitOfWork: UnitOfWork;
}

export type RepositoryParityFactory = (
  testFn: (ctx: RepositoryParityContext) => Promise<void>,
) => Promise<void>;

const OWNER_A = asOwnerId("parity-owner-a");
const OWNER_B = asOwnerId("parity-owner-b");

/**
 * Parameterized behavioral parity suite run identically against InMemory* and Drizzle* repositories (WP-2E).
 */
export function registerRepositoryContractParitySuite(withHarness: RepositoryParityFactory): void {
  it("enforces owner isolation, same-owner parent constraints, and optimistic version concurrency on tasks", async () => {
    await withHarness(async ({ taskRepository }) => {
      const parentA = await taskRepository.create(OWNER_A, {
        title: "Parent A",
        projectId: asProjectId("proj-alpha"),
      });
      const foreignB = await taskRepository.create(OWNER_B, { title: "Foreign B" });

      expect(parentA.projectId).toBe("proj-alpha");
      expect(parentA.priority).toBe("MEDIUM");

      const childA = await taskRepository.create(OWNER_A, {
        title: "Child A",
        parentTaskId: parentA.id,
      });
      expect(childA.parentTaskId).toBe(parentA.id);

      // Cross-owner isolation
      expect(await taskRepository.findById(OWNER_B, childA.id)).toBeNull();
      expect((await taskRepository.list(OWNER_B)).items.map((t) => t.id)).toEqual([foreignB.id]);
      expect(await taskRepository.update(OWNER_B, childA.id, { title: "Hijack" })).toBeNull();
      expect(
        await taskRepository.softDelete(OWNER_B, childA.id, "2026-12-16T10:05:00.000Z"),
      ).toBeNull();
      expect(
        await taskRepository.restore(OWNER_B, childA.id, "2026-12-16T10:06:00.000Z"),
      ).toBeNull();
      expect(
        await taskRepository.purge(OWNER_B, childA.id, {
          confirmedActionId: asPendingActionId("00000000-0000-0000-0000-000000000001"),
        }),
      ).toBe(false);

      // Cross-owner & self-parent rejections
      await expect(
        taskRepository.create(OWNER_A, { title: "Cross child", parentTaskId: foreignB.id }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        taskRepository.update(OWNER_A, childA.id, { parentTaskId: childA.id }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        taskRepository.update(OWNER_A, childA.id, { parentTaskId: foreignB.id }),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Optimistic locking
      const v2 = await taskRepository.update(
        OWNER_A,
        childA.id,
        { title: "Updated child" },
        { expectedVersion: 1 },
      );
      expect(v2?.version).toBe(2);

      await expect(
        taskRepository.update(OWNER_A, childA.id, { title: "Stale" }, { expectedVersion: 1 }),
      ).rejects.toBeInstanceOf(ConflictError);

      // Non-UUID lookup returns null cleanly
      expect(await taskRepository.findById(OWNER_A, asTaskId("nonexistent-id"))).toBeNull();
    });
  });

  it("matches views (inbox, today, upcoming, completed, trash), excludeCompleted, search escaping, NULLS LAST sorting, and cursors", async () => {
    await withHarness(async ({ taskRepository }) => {
      const tInbox = await taskRepository.create(OWNER_A, {
        title: "alpha 100%_item",
        priority: "LOW",
        nowIso: "2026-12-16T10:00:00.000Z",
      });
      const tToday = await taskRepository.create(OWNER_A, {
        title: "Beta due today",
        priority: "URGENT",
        dueAt: "2026-12-16T18:00:00.000Z", // Dec 16 23:30 Asia/Kolkata
        nowIso: "2026-12-16T10:01:00.000Z",
      });
      const tUpcoming = await taskRepository.create(OWNER_A, {
        title: "gamma upcoming",
        priority: "HIGH",
        dueAt: "2026-12-19T12:00:00.000Z",
        nowIso: "2026-12-16T10:02:00.000Z",
      });
      const tCompleted = await taskRepository.create(OWNER_A, {
        title: "Delta completed",
        status: "COMPLETED",
        dueAt: "2026-12-16T12:00:00.000Z",
        nowIso: "2026-12-16T10:03:00.000Z",
      });
      const tTrash = await taskRepository.create(OWNER_A, {
        title: "Epsilon trash",
        nowIso: "2026-12-16T10:04:00.000Z",
      });
      await taskRepository.softDelete(OWNER_A, tTrash.id, "2026-12-16T10:05:00.000Z");

      expect(
        (await taskRepository.list(OWNER_A, { view: "inbox" })).items.map((t) => t.id),
      ).toEqual([tInbox.id]);
      expect(
        (
          await taskRepository.list(OWNER_A, {
            view: "today",
            timezone: "Asia/Kolkata",
            nowIso: "2026-12-16T15:00:00.000Z",
          })
        ).items.map((t) => t.id),
      ).toEqual([tToday.id]);

      const upcomingRes = await taskRepository.list(OWNER_A, {
        view: "upcoming",
        timezone: "UTC",
        nowIso: "2026-12-16T10:00:00.000Z",
        sortBy: "dueAt",
        sortOrder: "asc",
      });
      expect(upcomingRes.items.map((t) => t.id)).toEqual([tToday.id, tUpcoming.id]);

      expect(
        (await taskRepository.list(OWNER_A, { view: "completed" })).items.map((t) => t.id),
      ).toEqual([tCompleted.id]);
      expect(
        (await taskRepository.list(OWNER_A, { view: "trash" })).items.map((t) => t.id),
      ).toEqual([tTrash.id]);

      // excludeCompleted reduces totalCount and excludes COMPLETED
      const activeOnly = await taskRepository.list(OWNER_A, { excludeCompleted: true });
      expect(activeOnly.totalCount).toBe(3);

      // Search escapes % and _ literally
      const escapedSearch = await taskRepository.list(OWNER_A, { search: "100%_" });
      expect(escapedSearch.items.map((t) => t.id)).toEqual([tInbox.id]);

      // dueAt ASC & DESC both keep NULLS LAST
      const dueAsc = await taskRepository.list(OWNER_A, { sortBy: "dueAt", sortOrder: "asc" });
      expect(dueAsc.items.map((t) => t.id)).toEqual([
        tCompleted.id,
        tToday.id,
        tUpcoming.id,
        tInbox.id,
      ]);
      const dueDesc = await taskRepository.list(OWNER_A, { sortBy: "dueAt", sortOrder: "desc" });
      expect(dueDesc.items.map((t) => t.id)).toEqual([
        tUpcoming.id,
        tToday.id,
        tCompleted.id,
        tInbox.id,
      ]);

      // Case-insensitive title ASC + cursor pagination
      const page1 = await taskRepository.list(OWNER_A, {
        sortBy: "title",
        sortOrder: "asc",
        limit: 2,
      });
      expect(page1.totalCount).toBe(4);
      expect(page1.items.map((t) => t.id)).toEqual([tInbox.id, tToday.id]);
      expect(page1.nextCursor).not.toBeNull();

      const page2 = await taskRepository.list(OWNER_A, {
        sortBy: "title",
        sortOrder: "asc",
        limit: 2,
        cursor: page1.nextCursor!,
      });
      expect(page2.items.map((t) => t.id)).toEqual([tCompleted.id, tUpcoming.id]);
      expect(page2.nextCursor).toBeNull();
    });
  });

  it("enforces soft-delete, restore, TASK_PURGE confirmation proof, and audit-record survival", async () => {
    await withHarness(async ({ taskRepository, pendingActionRepository }) => {
      const task = await taskRepository.create(OWNER_A, { title: "Purge target" });
      const activePurge = await pendingActionRepository.create(OWNER_A, {
        actionType: "TASK_PURGE",
        resourceId: task.id,
        summary: "Purge",
        payload: { expectedVersion: 1 },
        nowIso: "2026-12-16T10:00:00.000Z",
      });

      // Cannot purge non-trashed task
      await expect(
        taskRepository.purge(OWNER_A, task.id, { confirmedActionId: activePurge.id }),
      ).rejects.toBeInstanceOf(ConflictError);

      // Soft-delete -> restore -> soft-delete
      const deleted = await taskRepository.softDelete(OWNER_A, task.id, "2026-12-16T10:01:00.000Z");
      expect(deleted?.deletedAt).toBe("2026-12-16T10:01:00.000Z");
      const restored = await taskRepository.restore(OWNER_A, task.id, "2026-12-16T10:02:00.000Z");
      expect(restored?.deletedAt).toBeNull();
      await taskRepository.softDelete(OWNER_A, task.id, "2026-12-16T10:03:00.000Z");

      // PENDING confirmation rejected with ConflictError
      await expect(
        taskRepository.purge(OWNER_A, task.id, { confirmedActionId: activePurge.id }),
      ).rejects.toBeInstanceOf(ConflictError);

      // TASK_DELETE action cannot authorize TASK_PURGE
      const wrongType = await pendingActionRepository.create(OWNER_A, {
        actionType: "TASK_DELETE",
        resourceId: task.id,
        summary: "Wrong action",
        payload: {},
        nowIso: "2026-12-16T10:00:00.000Z",
      });
      await pendingActionRepository.consumeAndConfirm(
        OWNER_A,
        wrongType.id,
        "2026-12-16T10:03:30.000Z",
      );
      await expect(
        taskRepository.purge(OWNER_A, task.id, { confirmedActionId: wrongType.id }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Confirmed TASK_PURGE succeeds and preserves audit record
      const confirmed = await pendingActionRepository.consumeAndConfirm(
        OWNER_A,
        activePurge.id,
        "2026-12-16T10:04:00.000Z",
      );
      expect(confirmed.outcome).toBe("confirmed");
      expect(
        await taskRepository.purge(OWNER_A, task.id, { confirmedActionId: activePurge.id }),
      ).toBe(true);
      expect(await taskRepository.findById(OWNER_A, task.id, { includeDeleted: true })).toBeNull();

      const survivingAudit = await pendingActionRepository.findById(OWNER_A, activePurge.id);
      expect(survivingAudit?.status).toBe("CONFIRMED");
      expect(survivingAudit?.resourceId).toBe(task.id);
    });
  });

  it("enforces conversations, 30-message cap, clientRequestId idempotency, pending expiry, and agent traces", async () => {
    await withHarness(
      async ({
        taskRepository,
        conversationRepository,
        pendingActionRepository,
        agentRunRepository,
        unitOfWork,
      }) => {
        const c1 = await conversationRepository.createConversation(OWNER_A, {
          title: "C1",
          nowIso: "2026-12-16T10:00:00.000Z",
        });
        const c2 = await conversationRepository.createConversation(OWNER_A, {
          title: "C2",
          nowIso: "2026-12-16T10:01:00.000Z",
        });

        expect(await conversationRepository.findConversationById(OWNER_B, c1.id)).toBeNull();
        expect(
          await conversationRepository.listMessages(OWNER_A, asConversationId("nonexistent")),
        ).toEqual([]);

        const list1 = await conversationRepository.listConversations(OWNER_A, { limit: 1 });
        expect(list1.totalCount).toBe(2);
        expect(list1.items.map((c) => c.id)).toEqual([c2.id]);
        const list2 = await conversationRepository.listConversations(OWNER_A, {
          limit: 1,
          cursor: list1.nextCursor!,
        });
        expect(list2.items.map((c) => c.id)).toEqual([c1.id]);

        // 35 messages (batched in UoW tx) -> deduplicate retry -> cap at 30 chronological
        await unitOfWork.runInTransaction(async () => {
          for (let i = 1; i <= 35; i++) {
            await conversationRepository.appendMessage(OWNER_A, {
              conversationId: c1.id,
              role: i % 2 === 1 ? "user" : "assistant",
              parts: [{ type: "text", text: `m-${i}` }],
              clientRequestId: `req-${i}`,
              nowIso: new Date(Date.parse("2026-12-16T10:00:00.000Z") + i * 1000).toISOString(),
            });
          }
        });
        const retry = await conversationRepository.appendMessage(OWNER_A, {
          conversationId: c1.id,
          role: "user",
          parts: [{ type: "text", text: "m-35 retry" }],
          clientRequestId: "req-35",
          nowIso: "2026-12-16T10:10:00.000Z",
        });
        expect(retry.parts[0]).toEqual({ type: "text", text: "m-35" });

        const history = await conversationRepository.listMessages(OWNER_A, c1.id, { limit: 100 });
        expect(history).toHaveLength(30);
        expect(history[0]?.parts[0]).toEqual({ type: "text", text: "m-6" });
        expect(history[29]?.parts[0]).toEqual({ type: "text", text: "m-35" });

        // Pending action expiry persistence (C-2)
        const t = await taskRepository.create(OWNER_A, { title: "Expire test" });
        const act = await pendingActionRepository.create(OWNER_A, {
          conversationId: c1.id,
          actionType: "TASK_DELETE",
          resourceId: t.id,
          summary: "Delete",
          payload: {},
          nowIso: "2026-12-16T10:00:00.000Z",
        });
        const exp = await pendingActionRepository.consumeAndConfirm(
          OWNER_A,
          act.id,
          "2026-12-16T10:15:00.000Z",
        );
        expect(exp.outcome).toBe("expired");
        expect((await pendingActionRepository.findById(OWNER_A, act.id))?.status).toBe("EXPIRED");

        // AgentRun & ToolExecutionTrace
        const run = await agentRunRepository.createRun(OWNER_A, {
          conversationId: c1.id,
          requestId: "trace-1",
          nowIso: "2026-12-16T10:00:00.000Z",
        });
        await agentRunRepository.recordToolExecution(OWNER_A, {
          runId: run.id,
          agentId: "task-agent",
          agentVersion: "1.0.0",
          toolId: "listTasks",
          toolVersion: "1.0.0",
          stepIndex: 2,
          status: "COMPLETED",
          redactedArgsSummary: { view: "today" },
          resultSummary: { count: 1 },
          durationMs: 9,
          nowIso: "2026-12-16T10:00:02.000Z",
        });
        await agentRunRepository.recordToolExecution(OWNER_A, {
          runId: run.id,
          agentId: "task-agent",
          agentVersion: "1.0.0",
          toolId: "createTask",
          toolVersion: "1.0.0",
          stepIndex: 1,
          status: "COMPLETED",
          redactedArgsSummary: { title: "Draft" },
          resultSummary: { ok: true },
          durationMs: 7,
          nowIso: "2026-12-16T10:00:01.000Z",
        });
        const traces = await agentRunRepository.listToolExecutionsByRun(OWNER_A, run.id);
        expect(traces.map((tr) => tr.stepIndex)).toEqual([1, 2]);
        expect(await agentRunRepository.listToolExecutionsByRun(OWNER_B, run.id)).toEqual([]);
        expect(
          await agentRunRepository.listToolExecutionsByRun(OWNER_A, asAgentRunId("nonexistent")),
        ).toEqual([]);

        const finished = await agentRunRepository.updateRun(OWNER_A, run.id, {
          status: "COMPLETED",
          stepCount: 2,
          completedAt: "2026-12-16T10:00:05.000Z",
          usageSummary: { totalTokens: 21 },
        });
        expect(finished?.status).toBe("COMPLETED");
        await expect(
          agentRunRepository.updateRun(OWNER_A, run.id, {
            status: "FAILED",
            completedAt: "2026-12-16T10:00:06.000Z",
          }),
        ).rejects.toBeInstanceOf(ConflictError);
      },
    );
  });
}
