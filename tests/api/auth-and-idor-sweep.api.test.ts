import { afterEach, describe, expect, it } from "vitest";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { POST as chatPost } from "@/app/api/chat/route";
import { POST as confirmationCancelPost } from "@/app/api/confirmations/[confirmationId]/cancel/route";
import { POST as confirmationConfirmPost } from "@/app/api/confirmations/[confirmationId]/confirm/route";
import { GET as confirmationGet } from "@/app/api/confirmations/[confirmationId]/route";
import { GET as conversationGet } from "@/app/api/conversations/[conversationId]/route";
import { GET as conversationsGet, POST as conversationsPost } from "@/app/api/conversations/route";
import { DELETE as listDelete, PATCH as listPatch } from "@/app/api/lists/[listId]/route";
import { GET as listsGet, POST as listsPost } from "@/app/api/lists/route";
import {
  DELETE as stickyDelete,
  PATCH as stickyPatch,
} from "@/app/api/sticky-notes/[noteId]/route";
import { POST as stickyCreatePost, GET as stickyListGet } from "@/app/api/sticky-notes/route";
import { DELETE as tagDelete, PATCH as tagPatch } from "@/app/api/tags/[tagId]/route";
import { GET as tagsGet, POST as tagsPost } from "@/app/api/tags/route";
import { POST as taskCompletePost } from "@/app/api/tasks/[taskId]/complete/route";
import { POST as taskPurgePost } from "@/app/api/tasks/[taskId]/purge/route";
import { POST as taskReopenPost } from "@/app/api/tasks/[taskId]/reopen/route";
import { POST as taskRestorePost } from "@/app/api/tasks/[taskId]/restore/route";
import {
  DELETE as taskDelete,
  GET as taskGet,
  PATCH as taskPatch,
} from "@/app/api/tasks/[taskId]/route";
import { DELETE as taskTagDetachDelete } from "@/app/api/tasks/[taskId]/tags/[tagId]/route";
import { POST as taskTagAttachPost, GET as taskTagsGet } from "@/app/api/tasks/[taskId]/tags/route";
import { GET as taskCountsGet } from "@/app/api/tasks/counts/route";
import { GET as taskPendingGet } from "@/app/api/tasks/pending/route";
import { GET as tasksGet, POST as tasksPost } from "@/app/api/tasks/route";
import { POST as voiceTtsPost } from "@/app/api/voice/tts/route";
import { asOwnerId } from "@/domain/ids";
import { parseEnv } from "@/infrastructure/env";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";
import { createRateLimiter } from "@/infrastructure/rate-limiter";

function buildHighLimitLimiter() {
  return createRateLimiter({
    limits: {
      chat: { maxRequests: 500, windowMs: 60_000 },
      tts: { maxRequests: 500, windowMs: 60_000 },
      mutation: { maxRequests: 500, windowMs: 60_000 },
      read: { maxRequests: 500, windowMs: 60_000 },
      public: { maxRequests: 500, windowMs: 60_000 },
    },
  });
}

function makeJsonReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function makeParams<T extends Record<string, string>>(value: T) {
  return { params: Promise.resolve(value) };
}

describe("WP-4E.1 / WP-4E.3 — Complete authenticated API route 401 & cross-owner IDOR sweep", () => {
  afterEach(() => {
    resetApiRuntime();
  });

  it("fails closed with 401 on all 23 authenticated route modules when identity is disabled", async () => {
    const disabledEnv = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "memory",
      AI_MODE: "mock",
      IDENTITY_MODE: "disabled",
      ENABLE_SYNTHETIC_IDENTITY: "false",
    });
    setTestApiRuntime(
      createApiRuntime({
        env: disabledEnv,
        rateLimiter: buildHighLimitLimiter(),
      }),
    );

    const id = "00000000-0000-4000-8000-000000000001";
    const responses: Array<[string, Response]> = [
      ["GET /api/tasks", await tasksGet(makeJsonReq("http://localhost/api/tasks", "GET"))],
      [
        "POST /api/tasks",
        await tasksPost(makeJsonReq("http://localhost/api/tasks", "POST", { title: "X" })),
      ],
      [
        "GET /api/tasks/counts",
        await taskCountsGet(makeJsonReq("http://localhost/api/tasks/counts", "GET")),
      ],
      [
        "GET /api/tasks/pending",
        await taskPendingGet(makeJsonReq("http://localhost/api/tasks/pending", "GET")),
      ],
      [
        "GET /api/tasks/[id]",
        await taskGet(
          makeJsonReq(`http://localhost/api/tasks/${id}`, "GET"),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "PATCH /api/tasks/[id]",
        await taskPatch(
          makeJsonReq(`http://localhost/api/tasks/${id}`, "PATCH", { title: "Y" }),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "DELETE /api/tasks/[id]",
        await taskDelete(
          makeJsonReq(`http://localhost/api/tasks/${id}`, "DELETE"),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "POST /api/tasks/[id]/complete",
        await taskCompletePost(
          makeJsonReq(`http://localhost/api/tasks/${id}/complete`, "POST", {}),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "POST /api/tasks/[id]/reopen",
        await taskReopenPost(
          makeJsonReq(`http://localhost/api/tasks/${id}/reopen`, "POST", {}),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "POST /api/tasks/[id]/restore",
        await taskRestorePost(
          makeJsonReq(`http://localhost/api/tasks/${id}/restore`, "POST", {}),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "POST /api/tasks/[id]/purge",
        await taskPurgePost(
          makeJsonReq(`http://localhost/api/tasks/${id}/purge`, "POST", {}),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "GET /api/tasks/[id]/tags",
        await taskTagsGet(
          makeJsonReq(`http://localhost/api/tasks/${id}/tags`, "GET"),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "POST /api/tasks/[id]/tags",
        await taskTagAttachPost(
          makeJsonReq(`http://localhost/api/tasks/${id}/tags`, "POST", { tagId: id }),
          makeParams({ taskId: id }),
        ),
      ],
      [
        "DELETE /api/tasks/[id]/tags/[tagId]",
        await taskTagDetachDelete(
          makeJsonReq(`http://localhost/api/tasks/${id}/tags/${id}`, "DELETE"),
          makeParams({ taskId: id, tagId: id }),
        ),
      ],
      ["GET /api/lists", await listsGet(makeJsonReq("http://localhost/api/lists", "GET"))],
      [
        "POST /api/lists",
        await listsPost(makeJsonReq("http://localhost/api/lists", "POST", { name: "L" })),
      ],
      [
        "PATCH /api/lists/[id]",
        await listPatch(
          makeJsonReq(`http://localhost/api/lists/${id}`, "PATCH", { name: "L2" }),
          makeParams({ listId: id }),
        ),
      ],
      [
        "DELETE /api/lists/[id]",
        await listDelete(
          makeJsonReq(`http://localhost/api/lists/${id}`, "DELETE"),
          makeParams({ listId: id }),
        ),
      ],
      ["GET /api/tags", await tagsGet(makeJsonReq("http://localhost/api/tags", "GET"))],
      [
        "POST /api/tags",
        await tagsPost(makeJsonReq("http://localhost/api/tags", "POST", { name: "T" })),
      ],
      [
        "PATCH /api/tags/[id]",
        await tagPatch(
          makeJsonReq(`http://localhost/api/tags/${id}`, "PATCH", { name: "T2" }),
          makeParams({ tagId: id }),
        ),
      ],
      [
        "DELETE /api/tags/[id]",
        await tagDelete(
          makeJsonReq(`http://localhost/api/tags/${id}`, "DELETE"),
          makeParams({ tagId: id }),
        ),
      ],
      [
        "GET /api/sticky-notes",
        await stickyListGet(makeJsonReq("http://localhost/api/sticky-notes", "GET")),
      ],
      [
        "POST /api/sticky-notes",
        await stickyCreatePost(
          makeJsonReq("http://localhost/api/sticky-notes", "POST", { title: "N", content: "C" }),
        ),
      ],
      [
        "PATCH /api/sticky-notes/[id]",
        await stickyPatch(
          makeJsonReq(`http://localhost/api/sticky-notes/${id}`, "PATCH", { title: "N2" }),
          makeParams({ noteId: id }),
        ),
      ],
      [
        "DELETE /api/sticky-notes/[id]",
        await stickyDelete(
          makeJsonReq(`http://localhost/api/sticky-notes/${id}`, "DELETE"),
          makeParams({ noteId: id }),
        ),
      ],
      [
        "GET /api/conversations",
        await conversationsGet(makeJsonReq("http://localhost/api/conversations", "GET")),
      ],
      [
        "POST /api/conversations",
        await conversationsPost(makeJsonReq("http://localhost/api/conversations", "POST", {})),
      ],
      [
        "GET /api/conversations/[id]",
        await conversationGet(
          makeJsonReq(`http://localhost/api/conversations/${id}`, "GET"),
          makeParams({ conversationId: id }),
        ),
      ],
      [
        "GET /api/confirmations/[id]",
        await confirmationGet(
          makeJsonReq(`http://localhost/api/confirmations/${id}`, "GET"),
          makeParams({ confirmationId: id }),
        ),
      ],
      [
        "POST /api/confirmations/[id]/confirm",
        await confirmationConfirmPost(
          makeJsonReq(`http://localhost/api/confirmations/${id}/confirm`, "POST", {}),
          makeParams({ confirmationId: id }),
        ),
      ],
      [
        "POST /api/confirmations/[id]/cancel",
        await confirmationCancelPost(
          makeJsonReq(`http://localhost/api/confirmations/${id}/cancel`, "POST", {}),
          makeParams({ confirmationId: id }),
        ),
      ],
      [
        "POST /api/chat",
        await chatPost(makeJsonReq("http://localhost/api/chat", "POST", { message: "hi" })),
      ],
      [
        "POST /api/voice/tts",
        await voiceTtsPost(
          makeJsonReq("http://localhost/api/voice/tts", "POST", { text: "hello", bcp47: "en-IN" }),
        ),
      ],
    ];

    for (const [label, response] of responses) {
      expect(response.status, `${label} must return 401`).toBe(401);
    }
  });

  it("blocks cross-owner IDOR access (404) across tasks, lists, tags, sticky notes, conversations, and confirmations", async () => {
    const testEnv = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "memory",
      AI_MODE: "mock",
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
    });

    const sharedRuntime = createApiRuntime({
      env: testEnv,
      rateLimiter: buildHighLimitLimiter(),
    });

    const ownerARuntime = createApiRuntime({
      env: testEnv,
      services: sharedRuntime.services,
      identityResolver: createTestIdentityResolver({
        env: testEnv,
        testOverrideOwnerId: asOwnerId("owner-sweep-a"),
      }),
      rateLimiter: buildHighLimitLimiter(),
    });

    const ownerBRuntime = createApiRuntime({
      env: testEnv,
      services: sharedRuntime.services,
      identityResolver: createTestIdentityResolver({
        env: testEnv,
        testOverrideOwnerId: asOwnerId("owner-sweep-b"),
      }),
      rateLimiter: buildHighLimitLimiter(),
    });

    // Seed Owner A resources
    setTestApiRuntime(ownerARuntime);
    const taskRes = await tasksPost(
      makeJsonReq("http://localhost/api/tasks", "POST", { title: "Private Task A" }),
    );
    expect(taskRes.status).toBe(201);
    const taskId = ((await taskRes.json()) as { data: { id: string } }).data.id;

    const listRes = await listsPost(
      makeJsonReq("http://localhost/api/lists", "POST", { name: "Private List A" }),
    );
    expect(listRes.status).toBe(201);
    const listId = ((await listRes.json()) as { data: { id: string } }).data.id;

    const tagRes = await tagsPost(
      makeJsonReq("http://localhost/api/tags", "POST", { name: "private-tag-a" }),
    );
    expect(tagRes.status).toBe(201);
    const tagId = ((await tagRes.json()) as { data: { id: string } }).data.id;

    const noteRes = await stickyCreatePost(
      makeJsonReq("http://localhost/api/sticky-notes", "POST", {
        title: "Private Note A",
        content: "Secret",
      }),
    );
    expect(noteRes.status).toBe(201);
    const noteId = ((await noteRes.json()) as { data: { id: string } }).data.id;

    const convRes = await conversationsPost(
      makeJsonReq("http://localhost/api/conversations", "POST", { title: "Private Conv A" }),
    );
    expect(convRes.status).toBe(201);
    const convId = ((await convRes.json()) as { data: { id: string } }).data.id;

    // Soft-delete then request purge confirmation owned by A
    const delRes = await taskDelete(
      makeJsonReq(`http://localhost/api/tasks/${taskId}`, "DELETE"),
      makeParams({ taskId }),
    );
    expect(delRes.status).toBe(200);
    const purgeRes = await taskPurgePost(
      makeJsonReq(`http://localhost/api/tasks/${taskId}/purge`, "POST", {}),
      makeParams({ taskId }),
    );
    expect(purgeRes.status).toBe(202);
    const confirmationId = ((await purgeRes.json()) as { data: { confirmationId: string } }).data
      .confirmationId;

    // Switch to Owner B — every direct resource access must return 404
    setTestApiRuntime(ownerBRuntime);
    const idorChecks: Array<[string, Response]> = [
      [
        "GET task",
        await taskGet(
          makeJsonReq(`http://localhost/api/tasks/${taskId}`, "GET"),
          makeParams({ taskId }),
        ),
      ],
      [
        "PATCH task",
        await taskPatch(
          makeJsonReq(`http://localhost/api/tasks/${taskId}`, "PATCH", { title: "Hacked" }),
          makeParams({ taskId }),
        ),
      ],
      [
        "DELETE task",
        await taskDelete(
          makeJsonReq(`http://localhost/api/tasks/${taskId}`, "DELETE"),
          makeParams({ taskId }),
        ),
      ],
      [
        "GET task tags",
        await taskTagsGet(
          makeJsonReq(`http://localhost/api/tasks/${taskId}/tags`, "GET"),
          makeParams({ taskId }),
        ),
      ],
      [
        "PATCH list",
        await listPatch(
          makeJsonReq(`http://localhost/api/lists/${listId}`, "PATCH", { name: "Hacked" }),
          makeParams({ listId }),
        ),
      ],
      [
        "DELETE list",
        await listDelete(
          makeJsonReq(`http://localhost/api/lists/${listId}`, "DELETE"),
          makeParams({ listId }),
        ),
      ],
      [
        "PATCH tag",
        await tagPatch(
          makeJsonReq(`http://localhost/api/tags/${tagId}`, "PATCH", { name: "hacked" }),
          makeParams({ tagId }),
        ),
      ],
      [
        "DELETE tag",
        await tagDelete(
          makeJsonReq(`http://localhost/api/tags/${tagId}`, "DELETE"),
          makeParams({ tagId }),
        ),
      ],
      [
        "PATCH sticky note",
        await stickyPatch(
          makeJsonReq(`http://localhost/api/sticky-notes/${noteId}`, "PATCH", { title: "Hacked" }),
          makeParams({ noteId }),
        ),
      ],
      [
        "DELETE sticky note",
        await stickyDelete(
          makeJsonReq(`http://localhost/api/sticky-notes/${noteId}`, "DELETE"),
          makeParams({ noteId }),
        ),
      ],
      [
        "GET conversation",
        await conversationGet(
          makeJsonReq(`http://localhost/api/conversations/${convId}`, "GET"),
          makeParams({ conversationId: convId }),
        ),
      ],
      [
        "GET confirmation",
        await confirmationGet(
          makeJsonReq(`http://localhost/api/confirmations/${confirmationId}`, "GET"),
          makeParams({ confirmationId }),
        ),
      ],
      [
        "POST confirm",
        await confirmationConfirmPost(
          makeJsonReq(`http://localhost/api/confirmations/${confirmationId}/confirm`, "POST", {}),
          makeParams({ confirmationId }),
        ),
      ],
      [
        "POST cancel",
        await confirmationCancelPost(
          makeJsonReq(`http://localhost/api/confirmations/${confirmationId}/cancel`, "POST", {}),
          makeParams({ confirmationId }),
        ),
      ],
    ];

    for (const [label, response] of idorChecks) {
      expect(response.status, `${label} must return 404 for foreign owner`).toBe(404);
    }
  });
});
