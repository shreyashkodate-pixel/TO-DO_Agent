import { PgDialect, getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { AGENT_RUN_STATUSES, TOOL_EXECUTION_STATUSES } from "@/domain/agent-run";
import { MESSAGE_ROLES } from "@/domain/conversation";
import { PENDING_ACTION_STATUSES, PENDING_ACTION_TYPES } from "@/domain/pending-action";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/domain/task";
import {
  agentRuns,
  agentRunStatusEnum,
  conversations,
  drizzleSchema,
  messageRoleEnum,
  messages,
  pendingActions,
  pendingActionStatusEnum,
  pendingActionTypeEnum,
  POSTGRES_15_COMPOSITE_FK_UPGRADES,
  taskPriorityEnum,
  tasks,
  taskStatusEnum,
  toolExecutions,
  toolExecutionStatusEnum,
} from "@/repositories/drizzle/schema";

const dialect = new PgDialect();

function compileSql(fragment: Parameters<PgDialect["sqlToQuery"]>[0]): string {
  return dialect.sqlToQuery(fragment).sql;
}

describe("WP-2C Physical P0 Schema, Constraints & Indexes", () => {
  it("exposes all 10 approved tables (6 P0 + 4 WP-4C) and 7 enums", () => {
    const schemaKeys = Object.keys(drizzleSchema).sort();
    expect(schemaKeys).toEqual([
      "agentRunStatusEnum",
      "agentRuns",
      "conversations",
      "lists",
      "messageRoleEnum",
      "messages",
      "pendingActionStatusEnum",
      "pendingActionTypeEnum",
      "pendingActions",
      "stickyNotes",
      "tags",
      "taskPriorityEnum",
      "taskStatusEnum",
      "taskTags",
      "tasks",
      "toolExecutionStatusEnum",
      "toolExecutions",
    ]);

    expect(taskStatusEnum.enumValues).toEqual([...TASK_STATUSES]);
    expect(taskPriorityEnum.enumValues).toEqual([...TASK_PRIORITIES]);
    expect(messageRoleEnum.enumValues).toEqual([...MESSAGE_ROLES]);
    expect(pendingActionTypeEnum.enumValues).toEqual([...PENDING_ACTION_TYPES]);
    expect(pendingActionStatusEnum.enumValues).toEqual([...PENDING_ACTION_STATUSES]);
    expect(agentRunStatusEnum.enumValues).toEqual([...AGENT_RUN_STATUSES]);
    expect(toolExecutionStatusEnum.enumValues).toEqual([...TOOL_EXECUTION_STATUSES]);
  });

  it("defines tasks columns, defaults, checks, composite self-FK, and targeted view/sort indexes", () => {
    const cfg = getTableConfig(tasks);
    expect(cfg.name).toBe("tasks");

    const cols = Object.fromEntries(cfg.columns.map((c) => [c.name, c]));
    expect(Object.keys(cols).sort()).toEqual([
      "completed_at",
      "created_at",
      "deleted_at",
      "description",
      "due_at",
      "id",
      "owner_id",
      "parent_task_id",
      "priority",
      "project_id",
      "scheduled_end_at",
      "scheduled_start_at",
      "status",
      "title",
      "updated_at",
      "version",
    ]);

    expect(cols.id?.primary).toBe(true);
    expect(cols.owner_id?.notNull).toBe(true);
    expect(cols.owner_id?.dataType).toBe("string");
    expect(cols.parent_task_id?.notNull).toBe(false);
    // Nullable P1 projectId slot preserved as TEXT (OD-WP1B-01, OD-022)
    expect(cols.project_id?.notNull).toBe(false);
    expect(cols.project_id?.dataType).toBe("string");
    expect(cols.title?.notNull).toBe(true);
    expect(cols.description?.notNull).toBe(false);
    expect(cols.status?.notNull).toBe(true);
    expect(cols.status?.default).toBe("TODO");
    expect(cols.priority?.notNull).toBe(true);
    expect(cols.priority?.default).toBe("MEDIUM");
    expect(cols.version?.notNull).toBe(true);
    expect(cols.version?.default).toBe(1);
    expect(cols.deleted_at?.notNull).toBe(false);
    expect(cols.completed_at?.notNull).toBe(false);

    // Composite unique key (owner_id, id)
    expect(cfg.uniqueConstraints.map((u) => u.name)).toEqual(["tasks_owner_id_id_uq"]);
    expect(cfg.uniqueConstraints[0]?.columns.map((c) => c.name)).toEqual(["owner_id", "id"]);

    // All integrity CHECK constraints
    const checks = Object.fromEntries(cfg.checks.map((c) => [c.name, compileSql(c.value)]));
    expect(Object.keys(checks).sort()).toEqual([
      "tasks_completed_at_consistency_chk",
      "tasks_description_chk",
      "tasks_non_self_parent_chk",
      "tasks_owner_id_chk",
      "tasks_project_id_chk",
      "tasks_schedule_order_chk",
      "tasks_title_chk",
      "tasks_version_positive_chk",
    ]);
    expect(checks.tasks_owner_id_chk).toContain("^[A-Za-z0-9._:-]{1,128}$");
    expect(checks.tasks_non_self_parent_chk).toContain("<>");
    expect(checks.tasks_completed_at_consistency_chk).toContain("COMPLETED");

    // Composite self-FK (owner_id, parent_task_id) -> tasks(owner_id, id) + PG 15+ upgrade DDL
    expect(cfg.foreignKeys).toHaveLength(1);
    const parentFk = cfg.foreignKeys[0]!;
    const parentRef = parentFk.reference();
    expect(parentRef.name).toBe("tasks_parent_same_owner_fk");
    expect(parentRef.columns.map((c) => c.name)).toEqual(["owner_id", "parent_task_id"]);
    expect(parentRef.foreignColumns.map((c) => c.name)).toEqual(["owner_id", "id"]);
    expect(parentFk.onDelete).toBe("set null");

    const tasksPg15Upgrade = POSTGRES_15_COMPOSITE_FK_UPGRADES.find((u) => u.table === "tasks");
    expect(tasksPg15Upgrade?.sql).toContain('ON DELETE SET NULL ("parent_task_id")');

    // Targeted indexes (including NULLS LAST asc/desc on due_at)
    const idxMap = Object.fromEntries(cfg.indexes.map((i) => [i.config.name, i.config]));
    expect(Object.keys(idxMap).sort()).toEqual([
      "tasks_active_created_idx",
      "tasks_due_asc_idx",
      "tasks_due_desc_idx",
      "tasks_owner_active_project_idx",
      "tasks_owner_deleted_status_updated_idx",
      "tasks_parent_task_idx",
      "tasks_scheduled_start_idx",
    ]);
    expect(compileSql(idxMap.tasks_active_created_idx!.where!)).toContain("deleted_at");
    expect(idxMap.tasks_due_asc_idx!.columns[1]).toMatchObject({
      name: "due_at",
      indexConfig: { order: "asc", nulls: "last" },
    });
    expect(idxMap.tasks_due_desc_idx!.columns[1]).toMatchObject({
      name: "due_at",
      indexConfig: { order: "desc", nulls: "last" },
    });
  });

  it("defines conversations and messages with composite ownership FK and clientRequestId partial unique index", () => {
    const convCfg = getTableConfig(conversations);
    expect(convCfg.name).toBe("conversations");
    expect(convCfg.uniqueConstraints[0]?.name).toBe("conversations_owner_id_id_uq");
    expect(convCfg.uniqueConstraints[0]?.columns.map((c) => c.name)).toEqual(["owner_id", "id"]);
    expect(convCfg.checks.map((c) => c.name).sort()).toEqual([
      "conversations_owner_id_chk",
      "conversations_title_chk",
    ]);
    expect(convCfg.indexes.map((i) => i.config.name)).toEqual(["conversations_owner_updated_idx"]);

    const msgCfg = getTableConfig(messages);
    expect(msgCfg.name).toBe("messages");
    const msgCols = Object.fromEntries(msgCfg.columns.map((c) => [c.name, c]));
    expect(msgCols.owner_id?.notNull).toBe(true);
    expect(msgCols.conversation_id?.notNull).toBe(true);
    expect(msgCols.parts?.notNull).toBe(true);
    expect(msgCols.parts_schema_version?.default).toBe(1);
    expect(msgCols.client_request_id?.notNull).toBe(false);

    expect(msgCfg.checks.map((c) => c.name).sort()).toEqual([
      "messages_client_request_id_chk",
      "messages_owner_id_chk",
      "messages_parts_non_empty_array_chk",
      "messages_parts_schema_version_chk",
    ]);

    expect(msgCfg.foreignKeys).toHaveLength(1);
    const msgFk = msgCfg.foreignKeys[0]!;
    expect(msgFk.reference().name).toBe("messages_conversation_same_owner_fk");
    expect(msgFk.reference().columns.map((c) => c.name)).toEqual(["owner_id", "conversation_id"]);
    expect(msgFk.reference().foreignColumns.map((c) => c.name)).toEqual(["owner_id", "id"]);
    expect(msgFk.onDelete).toBe("cascade");

    const msgIdx = Object.fromEntries(msgCfg.indexes.map((i) => [i.config.name, i.config]));
    expect(msgIdx.messages_client_req_idempotency_uq?.unique).toBe(true);
    expect(compileSql(msgIdx.messages_client_req_idempotency_uq!.where!)).toContain(
      "client_request_id",
    );
    expect(msgIdx.messages_owner_conv_created_idx?.unique).toBe(false);
  });

  it("defines pending_actions preserving non-cascading resource_id audit survival and PG 15+ conversation SET NULL", () => {
    const cfg = getTableConfig(pendingActions);
    expect(cfg.name).toBe("pending_actions");

    const cols = Object.fromEntries(cfg.columns.map((c) => [c.name, c]));
    expect(cols.owner_id?.notNull).toBe(true);
    expect(cols.conversation_id?.notNull).toBe(false);
    expect(cols.resource_type?.default).toBe("task");
    expect(cols.resource_id?.notNull).toBe(true);
    expect(cols.status?.default).toBe("PENDING");
    expect(cols.resolved_at?.notNull).toBe(false);

    expect(cfg.checks.map((c) => c.name).sort()).toEqual([
      "pending_actions_expiry_order_chk",
      "pending_actions_owner_id_chk",
      "pending_actions_payload_obj_chk",
      "pending_actions_resolved_consistency_chk",
      "pending_actions_resource_type_chk",
      "pending_actions_summary_chk",
    ]);

    // Only conversation_id has an FK; resource_id intentionally has NO FK to tasks
    expect(cfg.foreignKeys).toHaveLength(1);
    const fk = cfg.foreignKeys[0]!;
    expect(fk.reference().name).toBe("pending_actions_conversation_same_owner_fk");
    expect(fk.reference().columns.map((c) => c.name)).toEqual(["owner_id", "conversation_id"]);
    expect(fk.reference().foreignColumns.map((c) => c.name)).toEqual(["owner_id", "id"]);
    expect(fk.onDelete).toBe("set null");

    const paPg15Upgrade = POSTGRES_15_COMPOSITE_FK_UPGRADES.find(
      (u) => u.table === "pending_actions",
    );
    expect(paPg15Upgrade?.sql).toContain('ON DELETE SET NULL ("conversation_id")');
    expect(cfg.indexes.map((i) => i.config.name)).toEqual([
      "pending_actions_owner_status_expires_idx",
    ]);
  });

  it("defines agent_runs and tool_executions with composite ownership FKs and execution-trace checks", () => {
    const runCfg = getTableConfig(agentRuns);
    expect(runCfg.name).toBe("agent_runs");
    expect(runCfg.uniqueConstraints[0]?.name).toBe("agent_runs_owner_id_id_uq");
    expect(runCfg.uniqueConstraints[0]?.columns.map((c) => c.name)).toEqual(["owner_id", "id"]);
    expect(runCfg.checks.map((c) => c.name).sort()).toEqual([
      "agent_runs_completed_consistency_chk",
      "agent_runs_owner_id_chk",
      "agent_runs_request_id_chk",
      "agent_runs_step_count_chk",
      "agent_runs_usage_summary_chk",
    ]);
    expect(runCfg.foreignKeys[0]?.reference().name).toBe("agent_runs_conversation_same_owner_fk");
    expect(runCfg.foreignKeys[0]?.onDelete).toBe("cascade");
    expect(runCfg.indexes.map((i) => i.config.name)).toEqual(["agent_runs_owner_conv_started_idx"]);

    const traceCfg = getTableConfig(toolExecutions);
    expect(traceCfg.name).toBe("tool_executions");
    expect(traceCfg.checks.map((c) => c.name).sort()).toEqual([
      "tool_executions_args_obj_chk",
      "tool_executions_duration_ms_chk",
      "tool_executions_owner_id_chk",
      "tool_executions_result_obj_chk",
      "tool_executions_step_index_chk",
    ]);
    expect(traceCfg.foreignKeys[0]?.reference().name).toBe("tool_executions_run_same_owner_fk");
    expect(traceCfg.foreignKeys[0]?.reference().columns.map((c) => c.name)).toEqual([
      "owner_id",
      "run_id",
    ]);
    expect(traceCfg.foreignKeys[0]?.onDelete).toBe("cascade");
    expect(traceCfg.indexes.map((i) => i.config.name)).toEqual([
      "tool_executions_owner_run_step_idx",
    ]);
  });
});
