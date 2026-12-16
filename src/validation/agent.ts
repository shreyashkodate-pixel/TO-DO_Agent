import { z } from "zod";
import { TASK_PRIORITIES } from "@/domain/task";
import { isoDateTimeSchema, nonEmptyTrimmedString } from "./common";
import {
  boundedEntityIdSchema,
  createTaskInputSchema,
  getPendingTasksQuerySchema,
  taskListQuerySchema,
  updateTaskInputSchema,
} from "./task";

export const DEFAULT_AGENT_EVENT_SCHEMA_VERSION = 1;
export const DEFAULT_TOOL_SCHEMA_VERSION = 1;

/**
 * Re-exported strict schemas ensuring 1:1 parity between shared TaskService inputs and P0 tools.
 * Every schema forbids `userId`, `ownerId`, and all unknown fields via `.strictObject`.
 */
export const createTaskToolSchema = createTaskInputSchema;
export const getAllTasksToolSchema = taskListQuerySchema;
export const getPendingTasksToolSchema = getPendingTasksQuerySchema;

export const getTaskByIdToolSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
  includeDeleted: z.boolean().optional(),
});

export const updateTaskToolSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
  expectedVersion: z.number().int().min(1).optional(),
  patch: updateTaskInputSchema,
});

export const deleteTaskToolSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
  reason: nonEmptyTrimmedString(200).optional(),
});

export const completeTaskToolSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
  expectedVersion: z.number().int().min(1).optional(),
});

export const reopenTaskToolSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
  expectedVersion: z.number().int().min(1).optional(),
});

export const restoreTaskToolSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
});

/**
 * Approved OD-013 (Option A) scoped priority-only update schema for Priority Agent.
 */
export const updateTaskPriorityToolSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
  priority: z.enum(TASK_PRIORITIES),
  expectedVersion: z.number().int().min(1).optional(),
});

/**
 * Normalized inbound orchestration request contract (server supplies TrustedRequestContext separately).
 */
export const orchestratorRequestSchema = z.strictObject({
  conversationId: boundedEntityIdSchema,
  message: nonEmptyTrimmedString(4000),
  clientRequestId: nonEmptyTrimmedString(128).nullable().optional(),
});

export const agentActivityEventTypeSchema = z.enum([
  "agent.started",
  "agent.progress",
  "agent.completed",
]);

export const toolLifecycleEventTypeSchema = z.enum([
  "tool.started",
  "tool.completed",
  "tool.failed",
]);

export const agentActivityEventDataSchema = z.strictObject({
  schemaVersion: z.literal(DEFAULT_AGENT_EVENT_SCHEMA_VERSION),
  eventType: agentActivityEventTypeSchema,
  runId: nonEmptyTrimmedString(128),
  sequence: z.number().int().min(1),
  timestamp: isoDateTimeSchema,
  agentId: nonEmptyTrimmedString(64),
  agentVersion: nonEmptyTrimmedString(32),
  stepIndex: z.number().int().min(0),
  summary: nonEmptyTrimmedString(500),
});

export const toolLifecycleEventDataSchema = z.strictObject({
  schemaVersion: z.literal(DEFAULT_AGENT_EVENT_SCHEMA_VERSION),
  eventType: toolLifecycleEventTypeSchema,
  runId: nonEmptyTrimmedString(128),
  sequence: z.number().int().min(1),
  timestamp: isoDateTimeSchema,
  agentId: nonEmptyTrimmedString(64),
  toolId: nonEmptyTrimmedString(64),
  toolVersion: z.number().int().min(1),
  stepIndex: z.number().int().min(0),
  ok: z.boolean().optional(),
  errorCode: nonEmptyTrimmedString(64).optional(),
  durationMs: z.number().finite().min(0).optional(),
  summary: nonEmptyTrimmedString(500),
});

export type AgentActivityEventData = z.infer<typeof agentActivityEventDataSchema>;
export type ToolLifecycleEventData = z.infer<typeof toolLifecycleEventDataSchema>;
export type OrchestratorRequestInput = z.infer<typeof orchestratorRequestSchema>;
