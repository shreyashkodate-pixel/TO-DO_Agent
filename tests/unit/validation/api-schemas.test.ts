import { describe, expect, it } from "vitest";
import {
  apiChatRequestBodySchema,
  apiCreateConversationBodySchema,
  apiCreateTaskBodySchema,
  apiEmptyActionBodySchema,
  apiPurgeTaskBodySchema,
  apiVersionActionBodySchema,
  confirmationIdParamSchema,
  conversationIdParamSchema,
  extractPatchAndVersion,
  parseConversationListSearchParams,
  parseGetConversationSearchParams,
  parseGetTaskByIdSearchParams,
  parsePendingTasksSearchParams,
  parseTaskListSearchParams,
  taskIdParamSchema,
} from "@/validation/api";

describe("validation/api strict HTTP schemas", () => {
  it("validates path parameters, valid queries, and request bodies accurately", () => {
    expect(taskIdParamSchema.parse({ taskId: "task-123" })).toEqual({ taskId: "task-123" });
    expect(conversationIdParamSchema.parse({ conversationId: "conv-1" })).toEqual({
      conversationId: "conv-1",
    });
    expect(confirmationIdParamSchema.parse({ confirmationId: "conf-1" })).toEqual({
      confirmationId: "conf-1",
    });

    const parsedTaskQuery = parseTaskListSearchParams(
      new URLSearchParams(
        "view=today&status=TODO&excludeCompleted=true&priority=HIGH&parentTaskId=null&sortBy=dueAt&sortOrder=asc&limit=25",
      ),
    );
    expect(parsedTaskQuery).toEqual({
      view: "today",
      status: "TODO",
      excludeCompleted: true,
      priority: "HIGH",
      parentTaskId: null,
      sortBy: "dueAt",
      sortOrder: "asc",
      limit: 25,
    });

    expect(
      parsePendingTasksSearchParams(
        new URLSearchParams("parentTaskId=task-parent&limit=10&sortOrder=desc"),
      ),
    ).toEqual({
      parentTaskId: "task-parent",
      limit: 10,
      sortOrder: "desc",
    });

    expect(parseGetTaskByIdSearchParams(new URLSearchParams("includeDeleted=false"))).toEqual({
      includeDeleted: false,
    });
    expect(parseConversationListSearchParams(new URLSearchParams("limit=5"))).toEqual({
      limit: 5,
    });
    expect(parseGetConversationSearchParams(new URLSearchParams("limit=30"))).toEqual({
      limit: 30,
    });

    expect(apiCreateTaskBodySchema.parse({ title: "Pay rent" }).title).toBe("Pay rent");
    expect(
      extractPatchAndVersion({
        title: "Updated rent",
        description: null,
        expectedVersion: 3,
      }),
    ).toEqual({
      patch: { title: "Updated rent", description: null },
      options: { expectedVersion: 3 },
    });
    expect(extractPatchAndVersion({ status: "IN_PROGRESS" })).toEqual({
      patch: { status: "IN_PROGRESS" },
      options: undefined,
    });
    expect(apiVersionActionBodySchema.parse({ expectedVersion: 2 })).toEqual({
      expectedVersion: 2,
    });
    expect(apiEmptyActionBodySchema.parse({})).toEqual({});
    expect(apiPurgeTaskBodySchema.parse({ reason: "Cleanup", conversationId: null })).toEqual({
      reason: "Cleanup",
      conversationId: null,
    });
    expect(apiCreateConversationBodySchema.parse({ title: "Planning" })).toEqual({
      title: "Planning",
    });
    expect(
      apiChatRequestBodySchema.parse({
        conversationId: null,
        message: "Hello",
        clientRequestId: "req-1",
      }),
    ).toEqual({
      conversationId: null,
      message: "Hello",
      clientRequestId: "req-1",
    });
  });

  it("rejects forged userId/ownerId, unknown keys, duplicate params, and malformed coercion", () => {
    const forgedCases: Array<() => unknown> = [
      () => taskIdParamSchema.parse({ taskId: "task-1", ownerId: "user-b" }),
      () => parseTaskListSearchParams(new URLSearchParams("userId=user-b")),
      () => parseTaskListSearchParams(new URLSearchParams("ownerId=user-b")),
      () => parseTaskListSearchParams(new URLSearchParams("excludeCompleted=yes")),
      () => parseTaskListSearchParams(new URLSearchParams("limit=12px")),
      () => parseTaskListSearchParams(new URLSearchParams("limit=101")),
      () => parseTaskListSearchParams(new URLSearchParams("limit=5&limit=10")),
      () => parseTaskListSearchParams(new URLSearchParams("limit=5&limit=10&limit=15")),
      () => parsePendingTasksSearchParams(new URLSearchParams("ownerId=bad")),
      () => parseGetTaskByIdSearchParams(new URLSearchParams("includeDeleted=1")),
      () => parseGetConversationSearchParams(new URLSearchParams("limit=31")),
      () => parseConversationListSearchParams(new URLSearchParams("userId=bad")),
      () => apiCreateTaskBodySchema.parse({ title: "Task", userId: "user-b" }),
      () => apiCreateTaskBodySchema.parse({ title: "Task", ownerId: "user-b" }),
      () => extractPatchAndVersion({ title: "X", ownerId: "user-b" }),
      () => extractPatchAndVersion({}),
      () => extractPatchAndVersion({ expectedVersion: 1 }),
      () => extractPatchAndVersion({ title: null }),
      () => apiVersionActionBodySchema.parse({ expectedVersion: 1, userId: "user-b" }),
      () => apiEmptyActionBodySchema.parse({ ownerId: "user-b" }),
      () => apiPurgeTaskBodySchema.parse({ force: true }),
      () => apiCreateConversationBodySchema.parse({ ownerId: "user-b" }),
      () => apiChatRequestBodySchema.parse({ message: "Hi", userId: "user-b" }),
      () => apiChatRequestBodySchema.parse({ message: "Hi", ownerId: "user-b" }),
      () => apiChatRequestBodySchema.parse({ conversationId: "conv-1", message: "   " }),
    ];

    for (const runCase of forgedCases) {
      expect(runCase).toThrow();
    }
  });

  it("rejects duplicate query parameters across realistic URLSearchParams inputs", () => {
    const duplicateQueryCases: Array<() => unknown> = [
      () => parseTaskListSearchParams(new URLSearchParams("view=today&view=upcoming")),
      () =>
        parseTaskListSearchParams(
          new URLSearchParams("excludeCompleted=true&excludeCompleted=false"),
        ),
      () => parseTaskListSearchParams(new URLSearchParams("search=&search=")),
      () => parseTaskListSearchParams(new URLSearchParams("parentTaskId=null&parentTaskId=task-1")),
      () =>
        parsePendingTasksSearchParams(
          new URLSearchParams("sortBy=dueAt&sortBy=priority&sortBy=title"),
        ),
      () =>
        parseGetTaskByIdSearchParams(
          new URLSearchParams("includeDeleted=true&includeDeleted=false"),
        ),
      () => parseConversationListSearchParams(new URLSearchParams("cursor=abc&cursor=def")),
      () => parseGetConversationSearchParams(new URLSearchParams("limit=5&limit=10")),
    ];

    for (const runCase of duplicateQueryCases) {
      expect(runCase).toThrow();
    }
  });
});
