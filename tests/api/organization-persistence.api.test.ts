import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { GET as listLists, POST as createList } from "@/app/api/lists/route";
import { DELETE as deleteList, PATCH as updateList } from "@/app/api/lists/[listId]/route";
import { GET as listStickyNotes, POST as createStickyNote } from "@/app/api/sticky-notes/route";
import {
  DELETE as deleteStickyNote,
  PATCH as updateStickyNote,
} from "@/app/api/sticky-notes/[noteId]/route";
import { GET as listTags, POST as createTag } from "@/app/api/tags/route";
import { DELETE as deleteTag, PATCH as updateTag } from "@/app/api/tags/[tagId]/route";
import { GET as getTaskCounts } from "@/app/api/tasks/counts/route";
import { GET as listTasks, POST as createTask } from "@/app/api/tasks/route";
import { GET as listTaskTags, POST as attachTaskTag } from "@/app/api/tasks/[taskId]/tags/route";
import { DELETE as detachTaskTag } from "@/app/api/tasks/[taskId]/tags/[tagId]/route";
import { parseEnv } from "@/infrastructure/env";
import { createRateLimiter } from "@/infrastructure/rate-limiter";

const OWNER_A = "wp4c-owner-a";
const OWNER_B = "wp4c-owner-b";

function makeReq(
  url: string,
  options: { method?: string; ownerId?: string; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = {
    "x-timezone": "UTC",
    "x-dev-synthetic-owner-id": options.ownerId ?? OWNER_A,
  };
  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
  };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  return new Request(url, init);
}

describe("WP-4C Core API & Persistence (Lists, Tags, Sticky Wall, Filtering, >100 Pagination)", () => {
  beforeEach(() => {
    const env = parseEnv({
      NODE_ENV: "development",
      STORAGE_MODE: "memory",
      AI_MODE: "mock",
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
    });
    setTestApiRuntime(
      createApiRuntime({
        env,
        // Bulk pagination fixture creates 115 tasks in a single tight loop; inject isolated limiter.
        rateLimiter: createRateLimiter({
          limits: {
            mutation: { maxRequests: 500, windowMs: 60_000 },
            read: { maxRequests: 500, windowMs: 60_000 },
          },
        }),
      }),
    );
  });

  afterEach(() => {
    setTestApiRuntime(null);
  });

  it("starts Lists empty (no auto-seeding), supports full CRUD, isolates owners, and clears tasks.projectId atomically on delete", async () => {
    // Empty initial state — never auto-seeds Personal/Work/Ideas
    const initialRes = await listLists(makeReq("http://localhost/api/lists"));
    expect(initialRes.status).toBe(200);
    const initialJson = (await initialRes.json()) as { data: unknown[] };
    expect(initialJson.data).toEqual([]);

    // Create list for owner A
    const createRes = await createList(
      makeReq("http://localhost/api/lists", {
        method: "POST",
        body: { name: "Product Launch", color: "coral" },
      }),
    );
    expect(createRes.status).toBe(201);
    const createdList = ((await createRes.json()) as { data: { id: string; name: string } }).data;
    expect(createdList.id).toBe("product-launch");

    // Assign a task to that list
    const taskRes = await createTask(
      makeReq("http://localhost/api/tasks", {
        method: "POST",
        body: { title: "Prepare press kit", projectId: createdList.id },
      }),
    );
    expect(taskRes.status).toBe(201);
    const createdTask = ((await taskRes.json()) as { data: { id: string; projectId: string } })
      .data;
    expect(createdTask.projectId).toBe(createdList.id);

    // Owner B cannot see or update Owner A's list
    const ownerBLists = await listLists(
      makeReq("http://localhost/api/lists", { ownerId: OWNER_B }),
    );
    expect(((await ownerBLists.json()) as { data: unknown[] }).data).toEqual([]);
    const ownerBUpdate = await updateList(
      makeReq(`http://localhost/api/lists/${createdList.id}`, {
        method: "PATCH",
        ownerId: OWNER_B,
        body: { name: "Hijack" },
      }),
      { params: Promise.resolve({ listId: createdList.id }) },
    );
    expect(ownerBUpdate.status).toBe(404);

    // Update list
    const patchRes = await updateList(
      makeReq(`http://localhost/api/lists/${createdList.id}`, {
        method: "PATCH",
        body: { name: "Launch Q1", color: "lavender" },
      }),
      { params: Promise.resolve({ listId: createdList.id }) },
    );
    expect(patchRes.status).toBe(200);
    expect(
      ((await patchRes.json()) as { data: { name: string; color: string } }).data,
    ).toMatchObject({ name: "Launch Q1", color: "lavender" });

    // Delete list -> clears tasks.projectId to null and preserves task
    const delRes = await deleteList(
      makeReq(`http://localhost/api/lists/${createdList.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ listId: createdList.id }) },
    );
    expect(delRes.status).toBe(200);

    const remainingTasksRes = await listTasks(makeReq("http://localhost/api/tasks?view=all"));
    const remaining = (
      (await remainingTasksRes.json()) as { data: Array<{ id: string; projectId: string | null }> }
    ).data;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe(createdTask.id);
    expect(remaining[0]?.projectId).toBeNull();
  });

  it("supports Tags CRUD, task-tag attach/detach, duplicate prevention, cross-owner blocking, and tag filtering", async () => {
    const tagRes = await createTag(
      makeReq("http://localhost/api/tags", {
        method: "POST",
        body: { name: "Deep Work", color: "cyan" },
      }),
    );
    expect(tagRes.status).toBe(201);
    const tagA = ((await tagRes.json()) as { data: { id: string; name: string } }).data;

    // Duplicate tag name (case-insensitive) rejected
    const dupRes = await createTag(
      makeReq("http://localhost/api/tags", {
        method: "POST",
        body: { name: "deep work" },
      }),
    );
    expect(dupRes.status).toBe(409);

    // Update tag
    const updRes = await updateTag(
      makeReq(`http://localhost/api/tags/${tagA.id}`, {
        method: "PATCH",
        body: { name: "Focus" },
      }),
      { params: Promise.resolve({ tagId: tagA.id }) },
    );
    expect(updRes.status).toBe(200);

    // Create task for owner A and tag for owner B
    const taskRes = await createTask(
      makeReq("http://localhost/api/tasks", {
        method: "POST",
        body: { title: "Write architecture memo", projectId: "work" },
      }),
    );
    const taskA = ((await taskRes.json()) as { data: { id: string } }).data;

    const tagBRes = await createTag(
      makeReq("http://localhost/api/tags", {
        method: "POST",
        ownerId: OWNER_B,
        body: { name: "SecretB" },
      }),
    );
    const tagB = ((await tagBRes.json()) as { data: { id: string } }).data;

    // Cross-user tag attach blocked
    const crossAttach = await attachTaskTag(
      makeReq(`http://localhost/api/tasks/${taskA.id}/tags`, {
        method: "POST",
        body: { tagId: tagB.id },
      }),
      { params: Promise.resolve({ taskId: taskA.id }) },
    );
    expect(crossAttach.status).toBe(404);

    // Attach tagA twice (idempotent)
    await attachTaskTag(
      makeReq(`http://localhost/api/tasks/${taskA.id}/tags`, {
        method: "POST",
        body: { tagId: tagA.id },
      }),
      { params: Promise.resolve({ taskId: taskA.id }) },
    );
    const attachAgain = await attachTaskTag(
      makeReq(`http://localhost/api/tasks/${taskA.id}/tags`, {
        method: "POST",
        body: { tagId: tagA.id },
      }),
      { params: Promise.resolve({ taskId: taskA.id }) },
    );
    expect(attachAgain.status).toBe(200);
    expect(((await attachAgain.json()) as { data: unknown[] }).data).toHaveLength(1);

    // Combined server-side projectId + tagId filter
    const filteredRes = await listTasks(
      makeReq(`http://localhost/api/tasks?view=all&projectId=work&tagId=${tagA.id}`),
    );
    expect(filteredRes.status).toBe(200);
    const filtered = ((await filteredRes.json()) as { data: Array<{ id: string }> }).data;
    expect(filtered.map((t) => t.id)).toEqual([taskA.id]);

    // Wrong projectId returns empty
    const wrongProj = await listTasks(
      makeReq(`http://localhost/api/tasks?view=all&projectId=other&tagId=${tagA.id}`),
    );
    expect(((await wrongProj.json()) as { data: unknown[] }).data).toHaveLength(0);

    // Detach tag
    const detachRes = await detachTaskTag(
      makeReq(`http://localhost/api/tasks/${taskA.id}/tags/${tagA.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ taskId: taskA.id, tagId: tagA.id }) },
    );
    expect(detachRes.status).toBe(200);

    const tagsAfter = await listTaskTags(makeReq(`http://localhost/api/tasks/${taskA.id}/tags`), {
      params: Promise.resolve({ taskId: taskA.id }),
    });
    expect(((await tagsAfter.json()) as { data: unknown[] }).data).toEqual([]);

    // Delete tag
    const delTagRes = await deleteTag(
      makeReq(`http://localhost/api/tags/${tagA.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ tagId: tagA.id }) },
    );
    expect(delTagRes.status).toBe(200);
    expect(
      ((await (await listTags(makeReq("http://localhost/api/tags"))).json()) as { data: unknown[] })
        .data,
    ).toEqual([]);
  });

  it("supports Sticky Wall CRUD with owner isolation", async () => {
    const createRes = await createStickyNote(
      makeReq("http://localhost/api/sticky-notes", {
        method: "POST",
        body: { title: "Brainstorm", content: "Idea 1", color: "yellow" },
      }),
    );
    expect(createRes.status).toBe(201);
    const note = ((await createRes.json()) as { data: { id: string; title: string } }).data;

    // Owner B cannot see or delete Owner A's note
    const bNotes = await listStickyNotes(
      makeReq("http://localhost/api/sticky-notes", { ownerId: OWNER_B }),
    );
    expect(((await bNotes.json()) as { data: unknown[] }).data).toEqual([]);
    const bDel = await deleteStickyNote(
      makeReq(`http://localhost/api/sticky-notes/${note.id}`, {
        method: "DELETE",
        ownerId: OWNER_B,
      }),
      { params: Promise.resolve({ noteId: note.id }) },
    );
    expect(bDel.status).toBe(404);

    // Update note
    const updRes = await updateStickyNote(
      makeReq(`http://localhost/api/sticky-notes/${note.id}`, {
        method: "PATCH",
        body: { title: "Updated", content: "Idea 2", color: "peach" },
      }),
      { params: Promise.resolve({ noteId: note.id }) },
    );
    expect(updRes.status).toBe(200);
    expect(
      ((await updRes.json()) as { data: { title: string; color: string } }).data,
    ).toMatchObject({ title: "Updated", color: "peach" });

    // Delete note
    const delRes = await deleteStickyNote(
      makeReq(`http://localhost/api/sticky-notes/${note.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ noteId: note.id }) },
    );
    expect(delRes.status).toBe(200);
  });

  it("paginates cleanly across >100 tasks with no duplicates, no missing rows, and accurate server counts", async () => {
    const TOTAL = 115;
    for (let i = 1; i <= TOTAL; i += 1) {
      await createTask(
        makeReq("http://localhost/api/tasks", {
          method: "POST",
          body: {
            title: `Task ${i}`,
            projectId: i % 2 === 0 ? "even-list" : "odd-list",
          },
        }),
      );
    }

    const collectedIds: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const qs = cursor
        ? `view=all&limit=50&cursor=${encodeURIComponent(cursor)}`
        : "view=all&limit=50";
      const res = await listTasks(makeReq(`http://localhost/api/tasks?${qs}`));
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        data: Array<{ id: string }>;
        meta: { pagination: { nextCursor: string | null; totalCount: number } };
      };
      expect(body.meta.pagination.totalCount).toBe(TOTAL);
      for (const item of body.data) {
        collectedIds.push(item.id);
      }
      cursor = body.meta.pagination.nextCursor;
      pages += 1;
    } while (cursor !== null);

    expect(pages).toBe(3);
    expect(collectedIds).toHaveLength(TOTAL);
    expect(new Set(collectedIds).size).toBe(TOTAL);

    // Server-side counts reflect all 115 tasks (not capped at 100)
    const countsRes = await getTaskCounts(makeReq("http://localhost/api/tasks/counts"));
    expect(countsRes.status).toBe(200);
    const counts = (
      (await countsRes.json()) as {
        data: { tasks: number; inbox: number; byList: Record<string, number> };
      }
    ).data;
    expect(counts.tasks).toBe(115);
    expect(counts.inbox).toBe(115);
    expect(counts.byList["even-list"]).toBe(57);
    expect(counts.byList["odd-list"]).toBe(58);
  });
});
