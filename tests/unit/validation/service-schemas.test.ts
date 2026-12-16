import { describe, expect, it } from "vitest";
import { validateWithSchema } from "@/validation/common";
import { createConfirmationInputSchema } from "@/validation/confirmation";
import {
  appendMessageInputSchema,
  conversationListQuerySchema,
  createConversationInputSchema,
  portMessageInputSchema,
} from "@/validation/conversation";
import {
  createTaskInputSchema,
  expectedVersionOptionSchema,
  getPendingTasksQuerySchema,
  taskListQuerySchema,
  updateTaskInputSchema,
} from "@/validation/task";

describe("validation/service-schemas (WP-1C .strict() & boundary rules)", () => {
  it("validates createTaskInputSchema and rejects forged userId/ownerId or conflicting dueAt fields", () => {
    const ok = validateWithSchema(createTaskInputSchema, {
      title: "  Ship WP-1C  ",
      priority: "URGENT",
      dueAtExpression: "tomorrow",
    });
    expect(ok.ok).toBe(true);

    // Reject forged userId / ownerId
    for (const extraKey of ["userId", "ownerId", "unknownField"]) {
      const res = validateWithSchema(createTaskInputSchema, {
        title: "Task",
        [extraKey]: "attacker",
      });
      expect(res.ok).toBe(false);
    }

    // Reject both dueAt and dueAtExpression
    expect(
      validateWithSchema(createTaskInputSchema, {
        title: "Task",
        dueAt: "2026-12-17T10:00:00Z",
        dueAtExpression: "tomorrow",
      }).ok,
    ).toBe(false);

    // Reject inverted scheduledStartAt > scheduledEndAt
    expect(
      validateWithSchema(createTaskInputSchema, {
        title: "Task",
        scheduledStartAt: "2026-12-17T12:00:00Z",
        scheduledEndAt: "2026-12-17T11:00:00Z",
      }).ok,
    ).toBe(false);
  });

  it("enforces canonical expectedVersion option separation and rejects empty/forged update patches", () => {
    expect(validateWithSchema(updateTaskInputSchema, { title: "Updated" }).ok).toBe(true);
    expect(validateWithSchema(updateTaskInputSchema, {}).ok).toBe(false);
    expect(validateWithSchema(updateTaskInputSchema, { title: "X", expectedVersion: 1 }).ok).toBe(
      false,
    );
    expect(validateWithSchema(updateTaskInputSchema, { title: "X", ownerId: "o2" }).ok).toBe(false);
    expect(
      validateWithSchema(updateTaskInputSchema, {
        dueAt: "2026-12-17T10:00:00Z",
        dueAtExpression: "today",
      }).ok,
    ).toBe(false);
    expect(
      validateWithSchema(updateTaskInputSchema, {
        scheduledStartAt: "2026-12-17T12:00:00Z",
        scheduledEndAt: "2026-12-17T10:00:00Z",
      }).ok,
    ).toBe(false);
    expect(validateWithSchema(expectedVersionOptionSchema, { expectedVersion: 2 }).ok).toBe(true);
    expect(validateWithSchema(expectedVersionOptionSchema, { expectedVersion: 0 }).ok).toBe(false);
  });

  it("validates task list & pending queries, conversation schemas, and confirmation schemas", () => {
    expect(
      validateWithSchema(taskListQuerySchema, {
        view: "all",
        excludeCompleted: true,
        limit: 50,
      }).ok,
    ).toBe(true);
    expect(validateWithSchema(taskListQuerySchema, { ownerId: "forged" }).ok).toBe(false);
    expect(validateWithSchema(getPendingTasksQuerySchema, { view: "trash" }).ok).toBe(false);

    expect(validateWithSchema(createConversationInputSchema, { title: "Sprint" }).ok).toBe(true);
    expect(validateWithSchema(createConversationInputSchema, { userId: "forged" }).ok).toBe(false);
    expect(
      validateWithSchema(appendMessageInputSchema, {
        conversationId: "conv-1",
        role: "user",
        parts: [{ type: "text", text: "hi" }],
      }).ok,
    ).toBe(true);
    expect(
      validateWithSchema(portMessageInputSchema, {
        role: "assistant",
        parts: [{ type: "tool-call", toolCallId: "tc-1", toolName: "createTask", args: {} }],
      }).ok,
    ).toBe(true);
    expect(
      validateWithSchema(appendMessageInputSchema, {
        conversationId: "conv-1",
        role: "user",
        parts: [],
      }).ok,
    ).toBe(false);
    expect(validateWithSchema(conversationListQuerySchema, { limit: 20 }).ok).toBe(true);

    expect(
      validateWithSchema(createConfirmationInputSchema, {
        actionType: "TASK_DELETE",
        resourceId: "task-1",
        expiryMinutes: 10,
      }).ok,
    ).toBe(true);
    expect(
      validateWithSchema(createConfirmationInputSchema, {
        actionType: "TASK_PURGE",
        resourceId: "task-1",
        ownerId: "forged",
      }).ok,
    ).toBe(false);
  });
});
