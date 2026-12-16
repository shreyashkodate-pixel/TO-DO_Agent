import { afterEach, describe, expect, it } from "vitest";
import {
  GET as listConversations,
  POST as createConversation,
} from "@/app/api/conversations/route";
import { GET as getConversationById } from "@/app/api/conversations/[conversationId]/route";
import { GET as getConfirmationById } from "@/app/api/confirmations/[confirmationId]/route";
import { POST as confirmAction } from "@/app/api/confirmations/[confirmationId]/confirm/route";
import { POST as cancelAction } from "@/app/api/confirmations/[confirmationId]/cancel/route";
import { DELETE as softDeleteTask, GET as getTaskById } from "@/app/api/tasks/[taskId]/route";
import { POST as purgeTask } from "@/app/api/tasks/[taskId]/purge/route";
import { POST as createTask } from "@/app/api/tasks/route";
import {
  createApiRuntime,
  resetApiRuntime,
  setTestApiRuntime,
  type ApiRuntime,
} from "@/app/api/_lib/runtime";
import { asOwnerId, asTaskId } from "@/domain/ids";
import { parseEnv } from "@/infrastructure/env";
import { ERROR_CODES } from "@/infrastructure/errors";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";

function makeHarness(initialNow = "2026-12-16T10:00:00.000Z") {
  const env = parseEnv({
    NODE_ENV: "test",
    IDENTITY_MODE: "synthetic",
    ENABLE_SYNTHETIC_IDENTITY: "true",
    AI_MODE: "mock",
  });

  let now = initialNow;
  let activeOwner = "owner-a";
  const runtime: ApiRuntime = createApiRuntime({
    env,
    clock: { nowIso: () => now },
    identityResolver: {
      async resolve() {
        return createTestIdentityResolver({ env, testOverrideOwnerId: activeOwner }).resolve();
      },
    },
  });
  setTestApiRuntime(runtime);

  return {
    runtime,
    asOwner(owner: string) {
      activeOwner = owner;
    },
    setNow(iso: string) {
      now = iso;
    },
  };
}

describe("API /api/conversations & /api/confirmations contracts, security & expiry", () => {
  afterEach(() => {
    resetApiRuntime();
  });

  it("supports conversation create/list pagination, bounded message history (<= 30), and cross-owner 404", async () => {
    const h = makeHarness("2026-12-16T10:00:00.000Z");

    h.setNow("2026-12-16T10:00:01.000Z");
    const c1 = await createConversation(
      new Request("http://localhost/api/conversations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Conv 1" }),
      }),
    );
    expect(c1.status).toBe(201);
    const conv1Id = ((await c1.json()) as { data: { id: string } }).data.id;

    h.setNow("2026-12-16T10:00:02.000Z");
    const c2 = await createConversation(
      new Request("http://localhost/api/conversations", { method: "POST" }),
    );
    expect(c2.status).toBe(201);
    const conv2Id = ((await c2.json()) as { data: { id: string } }).data.id;

    // Seed 35 messages via service to confirm bounded 30-message cap via HTTP GET
    const idA = await h.runtime.identityResolver.resolve();
    const svcCtx = { identity: idA, requestId: "seed", timezone: "UTC" };
    for (let i = 1; i <= 35; i++) {
      h.setNow(`2026-12-16T10:01:${String(i).padStart(2, "0")}.000Z`);
      await h.runtime.services.conversationService.appendMessage(svcCtx, {
        conversationId: conv1Id as never,
        role: i % 2 === 1 ? "user" : "assistant",
        parts: [{ type: "text", text: `Msg ${i}` }],
      });
    }

    const page1 = await listConversations(
      new Request("http://localhost/api/conversations?limit=1"),
    );
    const p1Body = (await page1.json()) as {
      data: Array<{ id: string }>;
      meta: { pagination: { nextCursor: string | null; totalCount: number } };
    };
    expect(page1.status).toBe(200);
    expect(p1Body.data[0]?.id).toBe(conv1Id);
    expect(p1Body.meta.pagination.totalCount).toBe(2);
    expect(p1Body.meta.pagination.nextCursor).not.toBeNull();

    const page2 = await listConversations(
      new Request(
        `http://localhost/api/conversations?limit=1&cursor=${encodeURIComponent(
          p1Body.meta.pagination.nextCursor!,
        )}`,
      ),
    );
    const p2Body = (await page2.json()) as { data: Array<{ id: string }> };
    expect(p2Body.data[0]?.id).toBe(conv2Id);

    const detail = await getConversationById(
      new Request(`http://localhost/api/conversations/${conv1Id}`),
      { params: Promise.resolve({ conversationId: conv1Id }) },
    );
    const detailBody = (await detail.json()) as {
      data: { conversation: { id: string }; messages: Array<{ parts: Array<{ text: string }> }> };
    };
    expect(detail.status).toBe(200);
    expect(detailBody.data.messages.length).toBe(30);
    expect(detailBody.data.messages[0]?.parts[0]?.text).toBe("Msg 6");

    // Explicit invalid limit > 30 fails validation
    const overLimit = await getConversationById(
      new Request(`http://localhost/api/conversations/${conv1Id}?limit=31`),
      { params: Promise.resolve({ conversationId: conv1Id }) },
    );
    expect(overLimit.status).toBe(400);

    // Owner B gets 404 on Owner A's conversation
    h.asOwner("owner-b");
    const foreignDetail = await getConversationById(
      new Request(`http://localhost/api/conversations/${conv1Id}`),
      { params: Promise.resolve({ conversationId: conv1Id }) },
    );
    expect(foreignDetail.status).toBe(404);
  });

  it("supports GET confirmation, atomic TASK_PURGE confirm/replay, cancel, persisted EXPIRED (C-2), and cross-owner 404", async () => {
    const h = makeHarness("2026-12-16T10:00:00.000Z");

    // Create 2 tasks for Owner A
    const t1Res = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Purge target" }),
      }),
    );
    const task1Id = ((await t1Res.json()) as { data: { id: string } }).data.id;

    const t2Res = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Cancel & expiry target" }),
      }),
    );
    const task2Id = ((await t2Res.json()) as { data: { id: string } }).data.id;

    // Move task1 to Trash, initiate TASK_PURGE confirmation -> 202 Accepted
    await softDeleteTask(
      new Request(`http://localhost/api/tasks/${task1Id}`, { method: "DELETE" }),
      {
        params: Promise.resolve({ taskId: task1Id }),
      },
    );
    const purgeInit = await purgeTask(
      new Request(`http://localhost/api/tasks/${task1Id}/purge`, { method: "POST" }),
      { params: Promise.resolve({ taskId: task1Id }) },
    );
    expect(purgeInit.status).toBe(202);
    const purgeConfId = ((await purgeInit.json()) as { data: { confirmationId: string } }).data
      .confirmationId;

    // GET /api/confirmations/[confirmationId] inspects cleanly without consuming (OD-017-05)
    const getConf = await getConfirmationById(
      new Request(`http://localhost/api/confirmations/${purgeConfId}`),
      { params: Promise.resolve({ confirmationId: purgeConfId }) },
    );
    expect(getConf.status).toBe(200);
    expect(
      ((await getConf.json()) as { data: { status: string; actionType: string } }).data.status,
    ).toBe("PENDING");

    // Cross-owner B gets 404 on GET, confirm, and cancel
    h.asOwner("owner-b");
    expect(
      (
        await getConfirmationById(
          new Request(`http://localhost/api/confirmations/${purgeConfId}`),
          {
            params: Promise.resolve({ confirmationId: purgeConfId }),
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await confirmAction(
          new Request(`http://localhost/api/confirmations/${purgeConfId}/confirm`, {
            method: "POST",
          }),
          { params: Promise.resolve({ confirmationId: purgeConfId }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await cancelAction(
          new Request(`http://localhost/api/confirmations/${purgeConfId}/cancel`, {
            method: "POST",
          }),
          { params: Promise.resolve({ confirmationId: purgeConfId }) },
        )
      ).status,
    ).toBe(404);

    // Owner A confirms -> permanent purge succeeds atomically; replay returns 409 CONFLICT
    h.asOwner("owner-a");
    const confirmed = await confirmAction(
      new Request(`http://localhost/api/confirmations/${purgeConfId}/confirm`, { method: "POST" }),
      { params: Promise.resolve({ confirmationId: purgeConfId }) },
    );
    expect(confirmed.status).toBe(200);
    expect(((await confirmed.json()) as { data: { status: string } }).data.status).toBe(
      "CONFIRMED",
    );

    const purgedCheck = await getTaskById(
      new Request(`http://localhost/api/tasks/${task1Id}?includeDeleted=true`),
      { params: Promise.resolve({ taskId: task1Id }) },
    );
    expect(purgedCheck.status).toBe(404);

    const replay = await confirmAction(
      new Request(`http://localhost/api/confirmations/${purgeConfId}/confirm`, { method: "POST" }),
      { params: Promise.resolve({ confirmationId: purgeConfId }) },
    );
    expect(replay.status).toBe(409);

    // Cancel flow on task2
    const idA = await h.runtime.identityResolver.resolve();
    const deleteAct = await h.runtime.services.confirmationService.createPendingAction(
      { identity: idA, requestId: "c-act", timezone: "UTC" },
      { actionType: "TASK_DELETE", resourceId: asTaskId(task2Id) },
    );
    const cancelled = await cancelAction(
      new Request(`http://localhost/api/confirmations/${deleteAct.id}/cancel`, { method: "POST" }),
      { params: Promise.resolve({ confirmationId: deleteAct.id }) },
    );
    expect(cancelled.status).toBe(200);
    expect(((await cancelled.json()) as { data: { status: string } }).data.status).toBe(
      "CANCELLED",
    );

    // Persisted EXPIRED (C-2) when time passes past 10m expiry
    const expAct = await h.runtime.services.confirmationService.createPendingAction(
      { identity: idA, requestId: "c-exp", timezone: "UTC" },
      { actionType: "TASK_DELETE", resourceId: asTaskId(task2Id) },
    );
    h.setNow("2026-12-16T10:15:00.000Z");
    const expiredRes = await confirmAction(
      new Request(`http://localhost/api/confirmations/${expAct.id}/confirm`, { method: "POST" }),
      { params: Promise.resolve({ confirmationId: expAct.id }) },
    );
    expect(expiredRes.status).toBe(409);
    expect(((await expiredRes.json()) as { error: { code: string } }).error.code).toBe(
      ERROR_CODES.CONFLICT,
    );

    const storedAfterExpire = await h.runtime.services.pendingActionRepository.findById(
      asOwnerId("owner-a"),
      expAct.id,
    );
    expect(storedAfterExpire?.status).toBe("EXPIRED");

    // Verify default pagination/limit & purge conversationId null/value branches
    const convDefault = await listConversations(new Request("http://localhost/api/conversations"));
    expect(convDefault.status).toBe(200);
    const createdConv = await createConversation(
      new Request("http://localhost/api/conversations", { method: "POST" }),
    );
    const convForPurgeId = ((await createdConv.json()) as { data: { id: string } }).data.id;
    expect(
      (
        await getConversationById(
          new Request(`http://localhost/api/conversations/${convForPurgeId}?limit=5`),
          { params: Promise.resolve({ conversationId: convForPurgeId }) },
        )
      ).status,
    ).toBe(200);
    await softDeleteTask(
      new Request(`http://localhost/api/tasks/${task2Id}`, { method: "DELETE" }),
      {
        params: Promise.resolve({ taskId: task2Id }),
      },
    );
    expect(
      (
        await purgeTask(
          new Request(`http://localhost/api/tasks/${task2Id}/purge`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ conversationId: null }),
          }),
          { params: Promise.resolve({ taskId: task2Id }) },
        )
      ).status,
    ).toBe(202);
    expect(
      (
        await purgeTask(
          new Request(`http://localhost/api/tasks/${task2Id}/purge`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ conversationId: convForPurgeId }),
          }),
          { params: Promise.resolve({ taskId: task2Id }) },
        )
      ).status,
    ).toBe(202);
  });
});
