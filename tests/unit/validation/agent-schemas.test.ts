import { describe, expect, it } from "vitest";
import {
  agentActivityEventDataSchema,
  completeTaskToolSchema,
  createTaskToolSchema,
  deleteTaskToolSchema,
  getAllTasksToolSchema,
  getPendingTasksToolSchema,
  getTaskByIdToolSchema,
  orchestratorRequestSchema,
  reopenTaskToolSchema,
  restoreTaskToolSchema,
  toolLifecycleEventDataSchema,
  updateTaskPriorityToolSchema,
  updateTaskToolSchema,
} from "@/validation/agent";

describe("validation/agent strict schemas", () => {
  it("validates all 10 approved P0 tool schemas cleanly on valid inputs", () => {
    expect(createTaskToolSchema.safeParse({ title: "Buy milk", priority: "HIGH" }).success).toBe(
      true,
    );
    expect(getAllTasksToolSchema.safeParse({ view: "today", limit: 10 }).success).toBe(true);
    expect(getTaskByIdToolSchema.safeParse({ taskId: "task-1" }).success).toBe(true);
    expect(
      updateTaskToolSchema.safeParse({
        taskId: "task-1",
        expectedVersion: 2,
        patch: { title: "Updated" },
      }).success,
    ).toBe(true);
    expect(deleteTaskToolSchema.safeParse({ taskId: "task-1", reason: "Duplicate" }).success).toBe(
      true,
    );
    expect(completeTaskToolSchema.safeParse({ taskId: "task-1" }).success).toBe(true);
    expect(getPendingTasksToolSchema.safeParse({ priority: "URGENT" }).success).toBe(true);
    expect(reopenTaskToolSchema.safeParse({ taskId: "task-1", expectedVersion: 1 }).success).toBe(
      true,
    );
    expect(restoreTaskToolSchema.safeParse({ taskId: "task-1" }).success).toBe(true);
    expect(
      updateTaskPriorityToolSchema.safeParse({
        taskId: "task-1",
        priority: "URGENT",
        expectedVersion: 3,
      }).success,
    ).toBe(true);
  });

  it("rejects forged userId, ownerId, and unknown fields across every tool & request schema", () => {
    const schemas = [
      { name: "createTaskToolSchema", schema: createTaskToolSchema, base: { title: "Task" } },
      { name: "getAllTasksToolSchema", schema: getAllTasksToolSchema, base: { limit: 5 } },
      { name: "getTaskByIdToolSchema", schema: getTaskByIdToolSchema, base: { taskId: "t1" } },
      {
        name: "updateTaskToolSchema",
        schema: updateTaskToolSchema,
        base: { taskId: "t1", patch: { title: "A" } },
      },
      { name: "deleteTaskToolSchema", schema: deleteTaskToolSchema, base: { taskId: "t1" } },
      { name: "completeTaskToolSchema", schema: completeTaskToolSchema, base: { taskId: "t1" } },
      {
        name: "getPendingTasksToolSchema",
        schema: getPendingTasksToolSchema,
        base: { priority: "LOW" },
      },
      { name: "reopenTaskToolSchema", schema: reopenTaskToolSchema, base: { taskId: "t1" } },
      { name: "restoreTaskToolSchema", schema: restoreTaskToolSchema, base: { taskId: "t1" } },
      {
        name: "updateTaskPriorityToolSchema",
        schema: updateTaskPriorityToolSchema,
        base: { taskId: "t1", priority: "HIGH" },
      },
      {
        name: "orchestratorRequestSchema",
        schema: orchestratorRequestSchema,
        base: { conversationId: "c1", message: "List my tasks" },
      },
    ];

    for (const entry of schemas) {
      expect(
        entry.schema.safeParse({ ...entry.base, userId: "forged-user" }).success,
        `${entry.name} must reject userId`,
      ).toBe(false);
      expect(
        entry.schema.safeParse({ ...entry.base, ownerId: "forged-owner" }).success,
        `${entry.name} must reject ownerId`,
      ).toBe(false);
      expect(
        entry.schema.safeParse({ ...entry.base, unexpectedExtra: true }).success,
        `${entry.name} must reject unknown keys`,
      ).toBe(false);
    }

    // Priority-only tool must reject title/status/description/deletedAt escalation attempts
    expect(
      updateTaskPriorityToolSchema.safeParse({
        taskId: "t1",
        priority: "HIGH",
        title: "Escalated field",
      }).success,
    ).toBe(false);
  });

  it("validates versioned stream event schemas (v1) cleanly", () => {
    expect(
      agentActivityEventDataSchema.safeParse({
        schemaVersion: 1,
        eventType: "agent.started",
        runId: "run-1",
        sequence: 1,
        timestamp: "2026-12-16T10:00:00.000Z",
        agentId: "task-agent",
        agentVersion: "1.0.0",
        stepIndex: 0,
        summary: "Dispatching task-agent",
      }).success,
    ).toBe(true);

    expect(
      toolLifecycleEventDataSchema.safeParse({
        schemaVersion: 2,
        eventType: "tool.completed",
        runId: "run-1",
        sequence: 2,
        timestamp: "2026-12-16T10:00:01.000Z",
        agentId: "task-agent",
        toolId: "createTask",
        toolVersion: 1,
        stepIndex: 0,
        ok: true,
        durationMs: 12,
        summary: "Created task",
      }).success,
    ).toBe(false);
  });
});
