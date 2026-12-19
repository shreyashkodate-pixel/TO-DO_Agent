import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  AGENT_RUN_STATUSES,
  TOOL_EXECUTION_STATUSES,
  type AgentRunStatus,
  type ToolExecutionStatus,
  type UsageSummary,
} from "@/domain/agent-run";
import { MESSAGE_ROLES, type MessagePart, type MessageRole } from "@/domain/conversation";
import {
  PENDING_ACTION_STATUSES,
  PENDING_ACTION_TYPES,
  type PendingActionStatus,
  type PendingActionType,
} from "@/domain/pending-action";
import { TASK_PRIORITIES, TASK_STATUSES, type TaskPriority, type TaskStatus } from "@/domain/task";

export const OWNER_ID_SQL_PATTERN = "^[A-Za-z0-9._:-]{1,128}$";

export const taskStatusEnum = pgEnum("task_status", [...TASK_STATUSES] as [
  TaskStatus,
  ...TaskStatus[],
]);

export const taskPriorityEnum = pgEnum("task_priority", [...TASK_PRIORITIES] as [
  TaskPriority,
  ...TaskPriority[],
]);

export const messageRoleEnum = pgEnum("message_role", [...MESSAGE_ROLES] as [
  MessageRole,
  ...MessageRole[],
]);

export const pendingActionTypeEnum = pgEnum("pending_action_type", [...PENDING_ACTION_TYPES] as [
  PendingActionType,
  ...PendingActionType[],
]);

export const pendingActionStatusEnum = pgEnum("pending_action_status", [
  ...PENDING_ACTION_STATUSES,
] as [PendingActionStatus, ...PendingActionStatus[]]);

export const agentRunStatusEnum = pgEnum("agent_run_status", [...AGENT_RUN_STATUSES] as [
  AgentRunStatus,
  ...AgentRunStatus[],
]);

export const toolExecutionStatusEnum = pgEnum("tool_execution_status", [
  ...TOOL_EXECUTION_STATUSES,
] as [ToolExecutionStatus, ...ToolExecutionStatus[]]);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    parentTaskId: uuid("parent_task_id"),
    // Nullable P1 structural slot (OD-WP1B-01); TEXT preserves Phase 1 non-UUID projectId compatibility (OD-022).
    projectId: text("project_id"),
    title: text("title").notNull(),
    description: text("description"),
    status: taskStatusEnum("status").notNull().default("TODO"),
    priority: taskPriorityEnum("priority").notNull().default("MEDIUM"),
    dueAt: timestamp("due_at", { withTimezone: true, mode: "date" }),
    scheduledStartAt: timestamp("scheduled_start_at", { withTimezone: true, mode: "date" }),
    scheduledEndAt: timestamp("scheduled_end_at", { withTimezone: true, mode: "date" }),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    unique("tasks_owner_id_id_uq").on(t.ownerId, t.id),
    check("tasks_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check(
      "tasks_project_id_chk",
      sql`${t.projectId} IS NULL OR char_length(btrim(${t.projectId})) BETWEEN 1 AND 128`,
    ),
    check("tasks_title_chk", sql`char_length(btrim(${t.title})) BETWEEN 1 AND 200`),
    check(
      "tasks_description_chk",
      sql`${t.description} IS NULL OR char_length(${t.description}) <= 10000`,
    ),
    check(
      "tasks_non_self_parent_chk",
      sql`${t.parentTaskId} IS NULL OR ${t.parentTaskId} <> ${t.id}`,
    ),
    check(
      "tasks_schedule_order_chk",
      sql`${t.scheduledStartAt} IS NULL OR ${t.scheduledEndAt} IS NULL OR ${t.scheduledStartAt} <= ${t.scheduledEndAt}`,
    ),
    check(
      "tasks_completed_at_consistency_chk",
      sql`(${t.status} = 'COMPLETED' AND ${t.completedAt} IS NOT NULL) OR (${t.status} <> 'COMPLETED' AND ${t.completedAt} IS NULL)`,
    ),
    check("tasks_version_positive_chk", sql`${t.version} >= 1`),
    // Drizzle 0.45.4 expresses 'set null' without column-list syntax; WP-2D custom SQL upgrades this FK to
    // PostgreSQL 15+ ON DELETE SET NULL (parent_task_id) so NOT NULL owner_id is preserved.
    foreignKey({
      name: "tasks_parent_same_owner_fk",
      columns: [t.ownerId, t.parentTaskId],
      foreignColumns: [t.ownerId, t.id],
    }).onDelete("set null"),
    index("tasks_active_created_idx")
      .on(t.ownerId, t.createdAt.desc(), t.id.asc())
      .where(sql`${t.deletedAt} IS NULL`),
    index("tasks_owner_deleted_status_updated_idx").on(
      t.ownerId,
      t.deletedAt,
      t.status,
      t.updatedAt.desc(),
      t.id.asc(),
    ),
    index("tasks_due_asc_idx")
      .on(t.ownerId, t.dueAt.asc().nullsLast(), t.id.asc())
      .where(sql`${t.deletedAt} IS NULL`),
    index("tasks_due_desc_idx")
      .on(t.ownerId, t.dueAt.desc().nullsLast(), t.id.asc())
      .where(sql`${t.deletedAt} IS NULL`),
    index("tasks_scheduled_start_idx")
      .on(t.ownerId, t.scheduledStartAt)
      .where(sql`${t.deletedAt} IS NULL AND ${t.scheduledStartAt} IS NOT NULL`),
    index("tasks_parent_task_idx")
      .on(t.ownerId, t.parentTaskId)
      .where(sql`${t.parentTaskId} IS NOT NULL`),
    index("tasks_owner_active_project_idx")
      .on(t.ownerId, t.projectId, t.createdAt.desc(), t.id.asc())
      .where(sql`${t.deletedAt} IS NULL AND ${t.projectId} IS NOT NULL`),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    title: text("title"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("conversations_owner_id_id_uq").on(t.ownerId, t.id),
    check("conversations_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check(
      "conversations_title_chk",
      sql`${t.title} IS NULL OR char_length(btrim(${t.title})) BETWEEN 1 AND 200`,
    ),
    index("conversations_owner_updated_idx").on(t.ownerId, t.updatedAt.desc(), t.id.asc()),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id").notNull(),
    ownerId: text("owner_id").notNull(),
    role: messageRoleEnum("role").notNull(),
    parts: jsonb("parts").$type<MessagePart[]>().notNull(),
    partsSchemaVersion: integer("parts_schema_version").notNull().default(1),
    clientRequestId: text("client_request_id"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    check("messages_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check(
      "messages_parts_non_empty_array_chk",
      sql`jsonb_typeof(${t.parts}) = 'array' AND jsonb_array_length(${t.parts}) >= 1`,
    ),
    check("messages_parts_schema_version_chk", sql`${t.partsSchemaVersion} >= 1`),
    check(
      "messages_client_request_id_chk",
      sql`${t.clientRequestId} IS NULL OR char_length(btrim(${t.clientRequestId})) BETWEEN 1 AND 128`,
    ),
    foreignKey({
      name: "messages_conversation_same_owner_fk",
      columns: [t.ownerId, t.conversationId],
      foreignColumns: [conversations.ownerId, conversations.id],
    }).onDelete("cascade"),
    uniqueIndex("messages_client_req_idempotency_uq")
      .on(t.ownerId, t.conversationId, t.clientRequestId, t.role)
      .where(sql`${t.clientRequestId} IS NOT NULL`),
    index("messages_owner_conv_created_idx").on(
      t.ownerId,
      t.conversationId,
      t.createdAt.asc(),
      t.id.asc(),
    ),
  ],
);

export const pendingActions = pgTable(
  "pending_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    conversationId: uuid("conversation_id"),
    actionType: pendingActionTypeEnum("action_type").notNull(),
    resourceType: text("resource_type").notNull().default("task"),
    // Intentionally non-cascading audit reference so TASK_PURGE deletes the task while retaining CONFIRMED proof.
    resourceId: uuid("resource_id").notNull(),
    summary: text("summary").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: pendingActionStatusEnum("status").notNull().default("PENDING"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [
    check("pending_actions_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check("pending_actions_resource_type_chk", sql`${t.resourceType} = 'task'`),
    check("pending_actions_summary_chk", sql`char_length(btrim(${t.summary})) BETWEEN 1 AND 500`),
    check("pending_actions_payload_obj_chk", sql`jsonb_typeof(${t.payload}) = 'object'`),
    check("pending_actions_expiry_order_chk", sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      "pending_actions_resolved_consistency_chk",
      sql`(${t.status} = 'PENDING' AND ${t.resolvedAt} IS NULL) OR (${t.status} <> 'PENDING' AND ${t.resolvedAt} IS NOT NULL)`,
    ),
    // WP-2D custom SQL upgrades this composite FK to PostgreSQL 15+ ON DELETE SET NULL (conversation_id).
    foreignKey({
      name: "pending_actions_conversation_same_owner_fk",
      columns: [t.ownerId, t.conversationId],
      foreignColumns: [conversations.ownerId, conversations.id],
    }).onDelete("set null"),
    index("pending_actions_owner_status_expires_idx").on(t.ownerId, t.status, t.expiresAt),
  ],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    requestId: text("request_id").notNull(),
    status: agentRunStatusEnum("status").notNull().default("RUNNING"),
    stepCount: integer("step_count").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
    errorCode: text("error_code"),
    usageSummary: jsonb("usage_summary").$type<UsageSummary | null>(),
  },
  (t) => [
    unique("agent_runs_owner_id_id_uq").on(t.ownerId, t.id),
    check("agent_runs_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check("agent_runs_request_id_chk", sql`char_length(btrim(${t.requestId})) >= 1`),
    check("agent_runs_step_count_chk", sql`${t.stepCount} >= 0`),
    check(
      "agent_runs_completed_consistency_chk",
      sql`(${t.status} = 'RUNNING' AND ${t.completedAt} IS NULL) OR (${t.status} <> 'RUNNING' AND ${t.completedAt} IS NOT NULL)`,
    ),
    check(
      "agent_runs_usage_summary_chk",
      sql`${t.usageSummary} IS NULL OR jsonb_typeof(${t.usageSummary}) = 'object'`,
    ),
    foreignKey({
      name: "agent_runs_conversation_same_owner_fk",
      columns: [t.ownerId, t.conversationId],
      foreignColumns: [conversations.ownerId, conversations.id],
    }).onDelete("cascade"),
    index("agent_runs_owner_conv_started_idx").on(t.ownerId, t.conversationId, t.startedAt.desc()),
  ],
);

export const toolExecutions = pgTable(
  "tool_executions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id").notNull(),
    ownerId: text("owner_id").notNull(),
    agentId: text("agent_id").notNull(),
    agentVersion: text("agent_version").notNull(),
    toolId: text("tool_id").notNull(),
    toolVersion: text("tool_version").notNull(),
    stepIndex: integer("step_index").notNull(),
    status: toolExecutionStatusEnum("status").notNull(),
    redactedArgsSummary: jsonb("redacted_args_summary").$type<Record<string, unknown>>().notNull(),
    resultSummary: jsonb("result_summary").$type<Record<string, unknown> | null>(),
    errorCode: text("error_code"),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    check("tool_executions_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check("tool_executions_step_index_chk", sql`${t.stepIndex} >= 0`),
    check("tool_executions_duration_ms_chk", sql`${t.durationMs} IS NULL OR ${t.durationMs} >= 0`),
    check("tool_executions_args_obj_chk", sql`jsonb_typeof(${t.redactedArgsSummary}) = 'object'`),
    check(
      "tool_executions_result_obj_chk",
      sql`${t.resultSummary} IS NULL OR jsonb_typeof(${t.resultSummary}) = 'object'`,
    ),
    foreignKey({
      name: "tool_executions_run_same_owner_fk",
      columns: [t.ownerId, t.runId],
      foreignColumns: [agentRuns.ownerId, agentRuns.id],
    }).onDelete("cascade"),
    index("tool_executions_owner_run_step_idx").on(
      t.ownerId,
      t.runId,
      t.stepIndex.asc(),
      t.createdAt.asc(),
    ),
  ],
);

/**
 * Canonical PostgreSQL 15+ column-specific ON DELETE SET NULL DDL required in WP-2D
 * to preserve NOT NULL owner_id on composite owner-scoped foreign keys.
 */
export const POSTGRES_15_COMPOSITE_FK_UPGRADES = [
  {
    table: "tasks",
    constraintName: "tasks_parent_same_owner_fk",
    sql: `ALTER TABLE "tasks" DROP CONSTRAINT IF EXISTS "tasks_parent_same_owner_fk", ADD CONSTRAINT "tasks_parent_same_owner_fk" FOREIGN KEY ("owner_id", "parent_task_id") REFERENCES "tasks" ("owner_id", "id") ON DELETE SET NULL ("parent_task_id");`,
  },
  {
    table: "pending_actions",
    constraintName: "pending_actions_conversation_same_owner_fk",
    sql: `ALTER TABLE "pending_actions" DROP CONSTRAINT IF EXISTS "pending_actions_conversation_same_owner_fk", ADD CONSTRAINT "pending_actions_conversation_same_owner_fk" FOREIGN KEY ("owner_id", "conversation_id") REFERENCES "conversations" ("owner_id", "id") ON DELETE SET NULL ("conversation_id");`,
  },
] as const;

export const lists = pgTable(
  "lists",
  {
    id: text("id").notNull(),
    ownerId: text("owner_id").notNull(),
    name: text("name").notNull(),
    color: text("color").notNull().default("cyan"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ name: "lists_pk", columns: [t.ownerId, t.id] }),
    check("lists_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check("lists_id_chk", sql`char_length(btrim(${t.id})) BETWEEN 1 AND 128`),
    check("lists_name_chk", sql`char_length(btrim(${t.name})) BETWEEN 1 AND 80`),
    check(
      "lists_color_chk",
      sql`${t.color} IN ('coral','cyan','yellow','peach','lavender','green')`,
    ),
    check("lists_sort_order_chk", sql`${t.sortOrder} >= 0`),
    index("lists_owner_sort_idx").on(t.ownerId, t.sortOrder.asc(), t.createdAt.asc(), t.id.asc()),
  ],
);

export const tags = pgTable(
  "tags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    name: text("name").notNull(),
    color: text("color").notNull().default("cyan"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("tags_owner_id_id_uq").on(t.ownerId, t.id),
    uniqueIndex("tags_owner_name_lower_uq").on(t.ownerId, sql`lower(btrim(${t.name}))`),
    check("tags_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check("tags_name_chk", sql`char_length(btrim(${t.name})) BETWEEN 1 AND 60`),
    check(
      "tags_color_chk",
      sql`${t.color} IN ('coral','cyan','yellow','peach','lavender','green')`,
    ),
  ],
);

export const taskTags = pgTable(
  "task_tags",
  {
    ownerId: text("owner_id").notNull(),
    taskId: uuid("task_id").notNull(),
    tagId: uuid("tag_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ name: "task_tags_pk", columns: [t.ownerId, t.taskId, t.tagId] }),
    check("task_tags_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    foreignKey({
      name: "task_tags_task_same_owner_fk",
      columns: [t.ownerId, t.taskId],
      foreignColumns: [tasks.ownerId, tasks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "task_tags_tag_same_owner_fk",
      columns: [t.ownerId, t.tagId],
      foreignColumns: [tags.ownerId, tags.id],
    }).onDelete("cascade"),
    index("task_tags_owner_tag_idx").on(t.ownerId, t.tagId, t.taskId),
  ],
);

export const stickyNotes = pgTable(
  "sticky_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull().default(""),
    color: text("color").notNull().default("yellow"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => [
    unique("sticky_notes_owner_id_id_uq").on(t.ownerId, t.id),
    check("sticky_notes_owner_id_chk", sql`${t.ownerId} ~ '^[A-Za-z0-9._:-]{1,128}$'`),
    check("sticky_notes_title_chk", sql`char_length(btrim(${t.title})) BETWEEN 1 AND 120`),
    check("sticky_notes_content_chk", sql`char_length(${t.content}) <= 5000`),
    check(
      "sticky_notes_color_chk",
      sql`${t.color} IN ('coral','cyan','yellow','peach','lavender','green')`,
    ),
    check("sticky_notes_sort_order_chk", sql`${t.sortOrder} >= 0`),
    index("sticky_notes_owner_sort_idx").on(
      t.ownerId,
      t.sortOrder.asc(),
      t.createdAt.asc(),
      t.id.asc(),
    ),
  ],
);

export const drizzleSchema = {
  taskStatusEnum,
  taskPriorityEnum,
  messageRoleEnum,
  pendingActionTypeEnum,
  pendingActionStatusEnum,
  agentRunStatusEnum,
  toolExecutionStatusEnum,
  tasks,
  conversations,
  messages,
  pendingActions,
  agentRuns,
  toolExecutions,
  lists,
  tags,
  taskTags,
  stickyNotes,
} as const;

export type DrizzleSchema = typeof drizzleSchema;
