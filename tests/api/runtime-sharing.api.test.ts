import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createApiRuntime,
  disposeApiRuntime,
  getApiRuntime,
  resetApiRuntime,
  setTestApiRuntime,
} from "@/app/api/_lib/runtime";
import { DELETE as taskDelete, PATCH as taskPatch } from "@/app/api/tasks/[taskId]/route";
import { GET as taskCountsGet } from "@/app/api/tasks/counts/route";
import { POST as tasksPost } from "@/app/api/tasks/route";
import { asOwnerId } from "@/domain/ids";
import { parseEnv } from "@/infrastructure/env";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";
import { createRateLimiter } from "@/infrastructure/rate-limiter";

function makeTestRuntime() {
  const env = parseEnv({
    NODE_ENV: "test",
    STORAGE_MODE: "memory",
    AI_MODE: "mock",
    IDENTITY_MODE: "synthetic",
    ENABLE_SYNTHETIC_IDENTITY: "true",
  });
  return createApiRuntime({
    env,
    identityResolver: createTestIdentityResolver({
      env,
      testOverrideOwnerId: asOwnerId("owner-runtime-share"),
    }),
    rateLimiter: createRateLimiter({
      limits: {
        chat: { maxRequests: 100, windowMs: 60_000 },
        tts: { maxRequests: 100, windowMs: 60_000 },
        mutation: { maxRequests: 100, windowMs: 60_000 },
        read: { maxRequests: 100, windowMs: 60_000 },
        public: { maxRequests: 100, windowMs: 60_000 },
      },
    }),
  });
}

describe("WP-4F (WP4F-02) — Shared globalThis ApiRuntime across route bundles", () => {
  afterEach(async () => {
    await disposeApiRuntime();
    vi.resetModules();
  });

  it("shares the exact same ApiRuntime instance across separately loaded module bundles", async () => {
    const runtimeA = makeTestRuntime();
    setTestApiRuntime(runtimeA);

    vi.resetModules();
    const reloaded = await import("@/app/api/_lib/runtime");
    expect(reloaded.getApiRuntime()).toBe(runtimeA);
    expect(getApiRuntime()).toBe(runtimeA);

    await reloaded.disposeApiRuntime();
    expect(reloaded.hasCustomApiRuntime()).toBe(false);
  });

  it("shares task create, update, soft-delete, and counts consistently across route handlers", async () => {
    setTestApiRuntime(makeTestRuntime());

    const createRes = await tasksPost(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Cross-bundle task", priority: "HIGH" }),
      }),
    );
    expect(createRes.status).toBe(201);
    const taskId = ((await createRes.json()) as { data: { id: string } }).data.id;

    const countsAfterCreate = await taskCountsGet(
      new Request("http://localhost/api/tasks/counts", { method: "GET" }),
    );
    expect(countsAfterCreate.status).toBe(200);
    const c1 = (await countsAfterCreate.json()) as {
      data: { inbox: number; tasks: number; trash: number };
    };
    expect(c1.data.inbox).toBe(1);
    expect(c1.data.tasks).toBe(1);
    expect(c1.data.trash).toBe(0);

    const patchRes = await taskPatch(
      new Request(`http://localhost/api/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Updated cross-bundle task", expectedVersion: 1 }),
      }),
      { params: Promise.resolve({ taskId }) },
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { data: { title: string; version: number } };
    expect(patched.data.title).toBe("Updated cross-bundle task");
    expect(patched.data.version).toBe(2);

    const deleteRes = await taskDelete(
      new Request(`http://localhost/api/tasks/${taskId}`, { method: "DELETE" }),
      { params: Promise.resolve({ taskId }) },
    );
    expect(deleteRes.status).toBe(200);

    const countsAfterDelete = await taskCountsGet(
      new Request("http://localhost/api/tasks/counts", { method: "GET" }),
    );
    expect(countsAfterDelete.status).toBe(200);
    const c2 = (await countsAfterDelete.json()) as {
      data: { inbox: number; tasks: number; trash: number };
    };
    expect(c2.data.inbox).toBe(0);
    expect(c2.data.tasks).toBe(0);
    expect(c2.data.trash).toBe(1);

    resetApiRuntime();
  });
});
