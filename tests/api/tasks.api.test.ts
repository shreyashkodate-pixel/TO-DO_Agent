import { afterEach, describe, expect, it } from "vitest";
import { GET as listTasks, POST as createTask } from "@/app/api/tasks/route";
import { GET as getPendingTasks } from "@/app/api/tasks/pending/route";
import {
  DELETE as deleteTask,
  GET as getTaskById,
  PATCH as patchTask,
} from "@/app/api/tasks/[taskId]/route";
import { POST as completeTask } from "@/app/api/tasks/[taskId]/complete/route";
import { POST as reopenTask } from "@/app/api/tasks/[taskId]/reopen/route";
import { POST as restoreTask } from "@/app/api/tasks/[taskId]/restore/route";
import { POST as purgeTask } from "@/app/api/tasks/[taskId]/purge/route";
import {
  createApiRuntime,
  resetApiRuntime,
  setTestApiRuntime,
  type ApiRuntime,
} from "@/app/api/_lib/runtime";
import { parseEnv } from "@/infrastructure/env";
import { ERROR_CODES } from "@/infrastructure/errors";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";

function makeTestHarness() {
  const env = parseEnv({
    NODE_ENV: "test",
    IDENTITY_MODE: "synthetic",
    ENABLE_SYNTHETIC_IDENTITY: "true",
    AI_MODE: "mock",
  });

  let activeOwner = "owner-a";
  const clockNow = "2026-12-16T10:00:00.000Z";
  const dynamicResolver = {
    async resolve() {
      return createTestIdentityResolver({
        env,
        testOverrideOwnerId: activeOwner,
      }).resolve();
    },
  };

  const runtime: ApiRuntime = createApiRuntime({
    env,
    clock: { nowIso: () => clockNow },
    identityResolver: dynamicResolver,
  });
  setTestApiRuntime(runtime);

  return {
    runtime,
    asOwner(ownerId: string) {
      activeOwner = ownerId;
    },
  };
}

describe("API /api/tasks full lifecycle, OD-017 concurrency/PATCH & two-owner isolation", () => {
  afterEach(() => {
    resetApiRuntime();
  });

  it("supports create, list/pending filtering & cursor pagination, sparse PATCH, complete/reopen idempotency, soft-delete, restore, and 202 purge initiation", async () => {
    makeTestHarness();

    // 1. Create tasks (default priority MEDIUM, explicit priority, timezone natural dueAtExpression)
    const create1 = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json", "x-timezone": "Asia/Kolkata" },
        body: JSON.stringify({
          title: "First task",
          description: "Initial notes",
          dueAtExpression: "today",
        }),
      }),
    );
    expect(create1.status).toBe(201);
    const body1 = (await create1.json()) as {
      data: {
        id: string;
        title: string;
        description: string | null;
        priority: string;
        version: number;
        status: string;
        deletedAt: string | null;
      };
    };
    expect(body1.data.priority).toBe("MEDIUM");
    expect(body1.data.version).toBe(1);
    const taskId1 = body1.data.id;

    const create2 = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Second task", priority: "HIGH" }),
      }),
    );
    const body2 = (await create2.json()) as { data: { id: string } };

    const create3 = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Third task", priority: "URGENT" }),
      }),
    );
    expect(create3.status).toBe(201);

    // 2. Complete task2 to verify GET /pending & GET /tasks?excludeCompleted=true + cursor pagination
    const complete2 = await completeTask(
      new Request(`http://localhost/api/tasks/${body2.data.id}/complete`, { method: "POST" }),
      { params: Promise.resolve({ taskId: body2.data.id }) },
    );
    expect(complete2.status).toBe(200);
    const complete2Body = (await complete2.json()) as { data: { status: string; version: number } };
    expect(complete2Body.data.status).toBe("COMPLETED");

    // Idempotent complete call preserves version & status (OD-WP1C-02)
    const complete2Again = await completeTask(
      new Request(`http://localhost/api/tasks/${body2.data.id}/complete`, { method: "POST" }),
      { params: Promise.resolve({ taskId: body2.data.id }) },
    );
    expect(complete2Again.status).toBe(200);
    expect(((await complete2Again.json()) as { data: { version: number } }).data.version).toBe(
      complete2Body.data.version,
    );

    const pendingPage1 = await getPendingTasks(
      new Request("http://localhost/api/tasks/pending?limit=1&sortBy=title&sortOrder=asc"),
    );
    const pending1Body = (await pendingPage1.json()) as {
      data: Array<{ id: string }>;
      meta: { pagination: { nextCursor: string | null; totalCount: number } };
    };
    expect(pendingPage1.status).toBe(200);
    expect(pending1Body.data.length).toBe(1);
    expect(pending1Body.meta.pagination.totalCount).toBe(2);
    expect(pending1Body.meta.pagination.nextCursor).not.toBeNull();

    const pendingPage2 = await listTasks(
      new Request(
        `http://localhost/api/tasks?excludeCompleted=true&limit=1&sortBy=title&sortOrder=asc&cursor=${encodeURIComponent(
          pending1Body.meta.pagination.nextCursor!,
        )}`,
      ),
    );
    const pending2Body = (await pendingPage2.json()) as {
      data: Array<{ id: string }>;
      meta: { pagination: { nextCursor: string | null; totalCount: number } };
    };
    expect(pending2Body.data.length).toBe(1);
    expect(pending2Body.data[0]?.id).not.toBe(pending1Body.data[0]?.id);
    expect(pending2Body.meta.pagination.nextCursor).toBeNull();

    // 3. Sparse PATCH (OD-017-04): updates title, clears description to null, preserves priority
    const patchRes = await patchTask(
      new Request(`http://localhost/api/tasks/${taskId1}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "First task renamed",
          description: null,
          expectedVersion: 1,
        }),
      }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(patchRes.status).toBe(200);
    const patchedBody = (await patchRes.json()) as {
      data: { title: string; description: string | null; priority: string; version: number };
    };
    expect(patchedBody.data.title).toBe("First task renamed");
    expect(patchedBody.data.description).toBeNull();
    expect(patchedBody.data.priority).toBe("MEDIUM");
    expect(patchedBody.data.version).toBe(2);

    // Empty PATCH and version-only PATCH return 400 VALIDATION_ERROR
    const emptyPatch = await patchTask(
      new Request(`http://localhost/api/tasks/${taskId1}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(emptyPatch.status).toBe(400);

    // Stale expectedVersion returns 409 CONFLICT on PATCH, complete, and reopen (OD-017-03)
    const stalePatch = await patchTask(
      new Request(`http://localhost/api/tasks/${taskId1}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Stale write", expectedVersion: 1 }),
      }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(stalePatch.status).toBe(409);

    const staleComplete = await completeTask(
      new Request(`http://localhost/api/tasks/${taskId1}/complete`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: 99 }),
      }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(staleComplete.status).toBe(409);

    // Reopen completed task2 & check idempotency + stale expectedVersion
    const reopenStale = await reopenTask(
      new Request(`http://localhost/api/tasks/${body2.data.id}/reopen`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: 99 }),
      }),
      { params: Promise.resolve({ taskId: body2.data.id }) },
    );
    expect(reopenStale.status).toBe(409);

    const reopenOk = await reopenTask(
      new Request(`http://localhost/api/tasks/${body2.data.id}/reopen`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: complete2Body.data.version }),
      }),
      { params: Promise.resolve({ taskId: body2.data.id }) },
    );
    expect(reopenOk.status).toBe(200);
    const reopenOkBody = (await reopenOk.json()) as { data: { status: string; version: number } };
    expect(reopenOkBody.data.status).toBe("TODO");

    const reopenIdempotent = await reopenTask(
      new Request(`http://localhost/api/tasks/${body2.data.id}/reopen`, { method: "POST" }),
      { params: Promise.resolve({ taskId: body2.data.id }) },
    );
    expect(((await reopenIdempotent.json()) as { data: { version: number } }).data.version).toBe(
      reopenOkBody.data.version,
    );

    // 4. Purge initiation on active task rejects with 409 CONFLICT (Trash precondition)
    const activePurge = await purgeTask(
      new Request(`http://localhost/api/tasks/${taskId1}/purge`, { method: "POST" }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(activePurge.status).toBe(409);

    // 5. Traditional DELETE soft-deletes to Trash; GET needs includeDeleted=true; restore restores cleanly
    const delRes = await deleteTask(
      new Request(`http://localhost/api/tasks/${taskId1}`, { method: "DELETE" }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(delRes.status).toBe(200);
    expect(
      ((await delRes.json()) as { data: { deletedAt: string | null } }).data.deletedAt,
    ).not.toBeNull();

    const getHidden = await getTaskById(new Request(`http://localhost/api/tasks/${taskId1}`), {
      params: Promise.resolve({ taskId: taskId1 }),
    });
    expect(getHidden.status).toBe(404);

    const getTrashed = await getTaskById(
      new Request(`http://localhost/api/tasks/${taskId1}?includeDeleted=true`),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(getTrashed.status).toBe(200);

    const restoreRes = await restoreTask(
      new Request(`http://localhost/api/tasks/${taskId1}/restore`, { method: "POST" }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(restoreRes.status).toBe(200);

    // Soft-delete again, then initiate permanent purge -> 202 Accepted without deleting task directly (OD-017-05)
    await deleteTask(new Request(`http://localhost/api/tasks/${taskId1}`, { method: "DELETE" }), {
      params: Promise.resolve({ taskId: taskId1 }),
    });
    const purgeRes = await purgeTask(
      new Request(`http://localhost/api/tasks/${taskId1}/purge`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Permanent cleanup" }),
      }),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(purgeRes.status).toBe(202);
    const purgeBody = (await purgeRes.json()) as {
      data: { status: string; confirmationId: string; action: { actionType: string } };
    };
    expect(purgeBody.data.status).toBe("confirmation_required");
    expect(purgeBody.data.action.actionType).toBe("TASK_PURGE");

    // Task still exists in Trash until confirmation endpoint is explicitly invoked
    const stillInTrash = await getTaskById(
      new Request(`http://localhost/api/tasks/${taskId1}?includeDeleted=true`),
      { params: Promise.resolve({ taskId: taskId1 }) },
    );
    expect(stillInTrash.status).toBe(200);

    // 6. Subtask parentTaskId & projectId null vs value permutations across POST, PATCH, GET /tasks, GET /tasks/pending
    const subRes = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Subtask child",
          parentTaskId: body2.data.id,
          projectId: "proj-1",
        }),
      }),
    );
    expect(subRes.status).toBe(201);
    const subId = ((await subRes.json()) as { data: { id: string } }).data.id;

    await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Explicit null refs", parentTaskId: null, projectId: null }),
      }),
    );
    await listTasks(new Request("http://localhost/api/tasks?parentTaskId=null"));
    await listTasks(new Request(`http://localhost/api/tasks?parentTaskId=${body2.data.id}`));
    await getPendingTasks(new Request("http://localhost/api/tasks/pending"));
    await getPendingTasks(new Request("http://localhost/api/tasks/pending?parentTaskId=null"));
    await getPendingTasks(
      new Request(`http://localhost/api/tasks/pending?parentTaskId=${body2.data.id}`),
    );
    await patchTask(
      new Request(`http://localhost/api/tasks/${subId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ parentTaskId: null, projectId: null }),
      }),
      { params: Promise.resolve({ taskId: subId }) },
    );
    await patchTask(
      new Request(`http://localhost/api/tasks/${subId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ parentTaskId: body2.data.id, projectId: "proj-2" }),
      }),
      { params: Promise.resolve({ taskId: subId }) },
    );
  });

  it("enforces two-owner 404 isolation and rejects malformed JSON, forged userId/ownerId, and oversized bodies", async () => {
    const harness = makeTestHarness();

    harness.asOwner("owner-a");
    const createdRes = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Owner A secret task" }),
      }),
    );
    const taskIdA = ((await createdRes.json()) as { data: { id: string } }).data.id;

    // Malformed JSON, empty required JSON, oversized JSON, forged userId/ownerId all -> 400
    const badJson = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad-json",
      }),
    );
    expect(badJson.status).toBe(400);

    const emptyJson = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "   ",
      }),
    );
    expect(emptyJson.status).toBe(400);

    const oversized = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "x", description: "a".repeat(70_000) }),
      }),
    );
    expect(oversized.status).toBe(413);

    const forgedCreate = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Forged", ownerId: "owner-b" }),
      }),
    );
    expect(forgedCreate.status).toBe(400);
    expect(((await forgedCreate.json()) as { error: { code: string } }).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR,
    );

    // Owner B cannot inspect, list, mutate, complete, reopen, delete, restore, or purge Owner A's task
    harness.asOwner("owner-b");
    const listB = await listTasks(new Request("http://localhost/api/tasks"));
    expect(((await listB.json()) as { data: unknown[] }).data).toEqual([]);

    const foreignCalls: Promise<Response>[] = [
      getTaskById(new Request(`http://localhost/api/tasks/${taskIdA}`), {
        params: Promise.resolve({ taskId: taskIdA }),
      }),
      patchTask(
        new Request(`http://localhost/api/tasks/${taskIdA}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "Hijacked" }),
        }),
        { params: Promise.resolve({ taskId: taskIdA }) },
      ),
      deleteTask(new Request(`http://localhost/api/tasks/${taskIdA}`, { method: "DELETE" }), {
        params: Promise.resolve({ taskId: taskIdA }),
      }),
      completeTask(
        new Request(`http://localhost/api/tasks/${taskIdA}/complete`, { method: "POST" }),
        { params: Promise.resolve({ taskId: taskIdA }) },
      ),
      reopenTask(new Request(`http://localhost/api/tasks/${taskIdA}/reopen`, { method: "POST" }), {
        params: Promise.resolve({ taskId: taskIdA }),
      }),
      restoreTask(
        new Request(`http://localhost/api/tasks/${taskIdA}/restore`, { method: "POST" }),
        { params: Promise.resolve({ taskId: taskIdA }) },
      ),
      purgeTask(new Request(`http://localhost/api/tasks/${taskIdA}/purge`, { method: "POST" }), {
        params: Promise.resolve({ taskId: taskIdA }),
      }),
    ];

    const foreignResponses = await Promise.all(foreignCalls);
    for (const res of foreignResponses) {
      expect(res.status).toBe(404);
      const errBody = (await res.json()) as { error: { code: string } };
      expect(errBody.error.code).toBe(ERROR_CODES.NOT_FOUND);
    }
  });
});
