CREATE TYPE "public"."agent_run_status" AS ENUM('RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."message_role" AS ENUM('user', 'assistant', 'system', 'tool');--> statement-breakpoint
CREATE TYPE "public"."pending_action_status" AS ENUM('PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."pending_action_type" AS ENUM('TASK_DELETE', 'TASK_PURGE');--> statement-breakpoint
CREATE TYPE "public"."task_priority" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('TODO', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."tool_execution_status" AS ENUM('STARTED', 'COMPLETED', 'FAILED');--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"conversation_id" uuid NOT NULL,
	"request_id" text NOT NULL,
	"status" "agent_run_status" DEFAULT 'RUNNING' NOT NULL,
	"step_count" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"error_code" text,
	"usage_summary" jsonb,
	CONSTRAINT "agent_runs_owner_id_id_uq" UNIQUE("owner_id","id"),
	CONSTRAINT "agent_runs_owner_id_chk" CHECK ("agent_runs"."owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
	CONSTRAINT "agent_runs_request_id_chk" CHECK (char_length(btrim("agent_runs"."request_id")) >= 1),
	CONSTRAINT "agent_runs_step_count_chk" CHECK ("agent_runs"."step_count" >= 0),
	CONSTRAINT "agent_runs_completed_consistency_chk" CHECK (("agent_runs"."status" = 'RUNNING' AND "agent_runs"."completed_at" IS NULL) OR ("agent_runs"."status" <> 'RUNNING' AND "agent_runs"."completed_at" IS NOT NULL)),
	CONSTRAINT "agent_runs_usage_summary_chk" CHECK ("agent_runs"."usage_summary" IS NULL OR jsonb_typeof("agent_runs"."usage_summary") = 'object')
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_owner_id_id_uq" UNIQUE("owner_id","id"),
	CONSTRAINT "conversations_owner_id_chk" CHECK ("conversations"."owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
	CONSTRAINT "conversations_title_chk" CHECK ("conversations"."title" IS NULL OR char_length(btrim("conversations"."title")) BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"role" "message_role" NOT NULL,
	"parts" jsonb NOT NULL,
	"parts_schema_version" integer DEFAULT 1 NOT NULL,
	"client_request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_owner_id_chk" CHECK ("messages"."owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
	CONSTRAINT "messages_parts_non_empty_array_chk" CHECK (jsonb_typeof("messages"."parts") = 'array' AND jsonb_array_length("messages"."parts") >= 1),
	CONSTRAINT "messages_parts_schema_version_chk" CHECK ("messages"."parts_schema_version" >= 1),
	CONSTRAINT "messages_client_request_id_chk" CHECK ("messages"."client_request_id" IS NULL OR char_length(btrim("messages"."client_request_id")) BETWEEN 1 AND 128)
);
--> statement-breakpoint
CREATE TABLE "pending_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"conversation_id" uuid,
	"action_type" "pending_action_type" NOT NULL,
	"resource_type" text DEFAULT 'task' NOT NULL,
	"resource_id" uuid NOT NULL,
	"summary" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "pending_action_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "pending_actions_owner_id_chk" CHECK ("pending_actions"."owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
	CONSTRAINT "pending_actions_resource_type_chk" CHECK ("pending_actions"."resource_type" = 'task'),
	CONSTRAINT "pending_actions_summary_chk" CHECK (char_length(btrim("pending_actions"."summary")) BETWEEN 1 AND 500),
	CONSTRAINT "pending_actions_payload_obj_chk" CHECK (jsonb_typeof("pending_actions"."payload") = 'object'),
	CONSTRAINT "pending_actions_expiry_order_chk" CHECK ("pending_actions"."expires_at" > "pending_actions"."created_at"),
	CONSTRAINT "pending_actions_resolved_consistency_chk" CHECK (("pending_actions"."status" = 'PENDING' AND "pending_actions"."resolved_at" IS NULL) OR ("pending_actions"."status" <> 'PENDING' AND "pending_actions"."resolved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"parent_task_id" uuid,
	"project_id" text,
	"title" text NOT NULL,
	"description" text,
	"status" "task_status" DEFAULT 'TODO' NOT NULL,
	"priority" "task_priority" DEFAULT 'MEDIUM' NOT NULL,
	"due_at" timestamp with time zone,
	"scheduled_start_at" timestamp with time zone,
	"scheduled_end_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tasks_owner_id_id_uq" UNIQUE("owner_id","id"),
	CONSTRAINT "tasks_owner_id_chk" CHECK ("tasks"."owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
	CONSTRAINT "tasks_project_id_chk" CHECK ("tasks"."project_id" IS NULL OR char_length(btrim("tasks"."project_id")) BETWEEN 1 AND 128),
	CONSTRAINT "tasks_title_chk" CHECK (char_length(btrim("tasks"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "tasks_description_chk" CHECK ("tasks"."description" IS NULL OR char_length("tasks"."description") <= 10000),
	CONSTRAINT "tasks_non_self_parent_chk" CHECK ("tasks"."parent_task_id" IS NULL OR "tasks"."parent_task_id" <> "tasks"."id"),
	CONSTRAINT "tasks_schedule_order_chk" CHECK ("tasks"."scheduled_start_at" IS NULL OR "tasks"."scheduled_end_at" IS NULL OR "tasks"."scheduled_start_at" <= "tasks"."scheduled_end_at"),
	CONSTRAINT "tasks_completed_at_consistency_chk" CHECK (("tasks"."status" = 'COMPLETED' AND "tasks"."completed_at" IS NOT NULL) OR ("tasks"."status" <> 'COMPLETED' AND "tasks"."completed_at" IS NULL)),
	CONSTRAINT "tasks_version_positive_chk" CHECK ("tasks"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "tool_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"agent_version" text NOT NULL,
	"tool_id" text NOT NULL,
	"tool_version" text NOT NULL,
	"step_index" integer NOT NULL,
	"status" "tool_execution_status" NOT NULL,
	"redacted_args_summary" jsonb NOT NULL,
	"result_summary" jsonb,
	"error_code" text,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tool_executions_owner_id_chk" CHECK ("tool_executions"."owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
	CONSTRAINT "tool_executions_step_index_chk" CHECK ("tool_executions"."step_index" >= 0),
	CONSTRAINT "tool_executions_duration_ms_chk" CHECK ("tool_executions"."duration_ms" IS NULL OR "tool_executions"."duration_ms" >= 0),
	CONSTRAINT "tool_executions_args_obj_chk" CHECK (jsonb_typeof("tool_executions"."redacted_args_summary") = 'object'),
	CONSTRAINT "tool_executions_result_obj_chk" CHECK ("tool_executions"."result_summary" IS NULL OR jsonb_typeof("tool_executions"."result_summary") = 'object')
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_conversation_same_owner_fk" FOREIGN KEY ("owner_id","conversation_id") REFERENCES "public"."conversations"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_same_owner_fk" FOREIGN KEY ("owner_id","conversation_id") REFERENCES "public"."conversations"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_actions" ADD CONSTRAINT "pending_actions_conversation_same_owner_fk" FOREIGN KEY ("owner_id","conversation_id") REFERENCES "public"."conversations"("owner_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_same_owner_fk" FOREIGN KEY ("owner_id","parent_task_id") REFERENCES "public"."tasks"("owner_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tool_executions" ADD CONSTRAINT "tool_executions_run_same_owner_fk" FOREIGN KEY ("owner_id","run_id") REFERENCES "public"."agent_runs"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_runs_owner_conv_started_idx" ON "agent_runs" USING btree ("owner_id","conversation_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "conversations_owner_updated_idx" ON "conversations" USING btree ("owner_id","updated_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_client_req_idempotency_uq" ON "messages" USING btree ("owner_id","conversation_id","client_request_id","role") WHERE "messages"."client_request_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "messages_owner_conv_created_idx" ON "messages" USING btree ("owner_id","conversation_id","created_at","id");--> statement-breakpoint
CREATE INDEX "pending_actions_owner_status_expires_idx" ON "pending_actions" USING btree ("owner_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "tasks_active_created_idx" ON "tasks" USING btree ("owner_id","created_at" DESC NULLS LAST,"id") WHERE "tasks"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "tasks_owner_deleted_status_updated_idx" ON "tasks" USING btree ("owner_id","deleted_at","status","updated_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "tasks_due_asc_idx" ON "tasks" USING btree ("owner_id","due_at","id") WHERE "tasks"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "tasks_due_desc_idx" ON "tasks" USING btree ("owner_id","due_at" DESC NULLS LAST,"id") WHERE "tasks"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "tasks_scheduled_start_idx" ON "tasks" USING btree ("owner_id","scheduled_start_at") WHERE "tasks"."deleted_at" IS NULL AND "tasks"."scheduled_start_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "tasks_parent_task_idx" ON "tasks" USING btree ("owner_id","parent_task_id") WHERE "tasks"."parent_task_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "tool_executions_owner_run_step_idx" ON "tool_executions" USING btree ("owner_id","run_id","step_index","created_at");