# Physical Database Schema Specification (`WP-2A`)
## TO-DO — P0 PostgreSQL Tables, Enums, Constraints & Indexes

**Project:** TO-DO *(temporary project name; official application name pending Product Owner decision)*  
**Work Package:** Phase 2 — `WP-2A` (`OD-021`, `OD-022`, and `C-WP2A-02` Approved by PO `2026-12-16`)  
**Target Engine:** Supabase PostgreSQL `>= 15` (`server_version_num >= 150000`)  
**ORM / Migration Tool:** Drizzle ORM (`src/repositories/drizzle/schema.ts`) + Drizzle Kit (`drizzle/`)  
**Date:** `2026-12-16`

---

## 1. Scope & Excluded P1 Entities

Per approved `OD-001` and proposed `OD-019`/`OD-020`/`OD-022` (`Option A`), Phase 2 materializes **exactly the 6 P0 tables** matching Phase 1 domain models (`src/domain/*.ts`):
1. `tasks`
2. `conversations`
3. `messages`
4. `pending_actions`
5. `agent_runs`
6. `tool_executions`

**Deferred Tables (Not Created in Phase 2 P0):** `projects`, `categories`, `tags`, `task_tags`, `checklists`, `checklist_items`, `reminders`, `recurrence_rules`, `outbox_jobs`, `goals`, `goal_events`, `habits`, `habit_logs`, `memory_records`, and `idempotency_records` *(note: general HTTP `Idempotency-Key` persistence remains deferred per `OD-017-03` unless separately authorized by PO)*.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
  tasks {
    uuid id PK
    text owner_id "NOT NULL, CHECK OWNER_ID_PATTERN"
    uuid parent_task_id "NULL, composite self-FK (owner_id, parent_task_id)"
    text project_id "NULL (P1 slot, OD-WP1B-01)"
    text title "NOT NULL, 1..200 trimmed"
    text description "NULL, <=10000"
    task_status status "NOT NULL DEFAULT TODO"
    task_priority priority "NOT NULL DEFAULT MEDIUM"
    timestamptz due_at "NULL"
    timestamptz scheduled_start_at "NULL"
    timestamptz scheduled_end_at "NULL"
    timestamptz completed_at "NULL"
    timestamptz deleted_at "NULL"
    timestamptz created_at "NOT NULL"
    timestamptz updated_at "NOT NULL"
    integer version "NOT NULL DEFAULT 1"
  }
  conversations {
    uuid id PK
    text owner_id "NOT NULL"
    text title "NULL, 1..200 trimmed"
    timestamptz created_at "NOT NULL"
    timestamptz updated_at "NOT NULL"
  }
  messages {
    uuid id PK
    uuid conversation_id "NOT NULL, composite FK"
    text owner_id "NOT NULL"
    message_role role "NOT NULL"
    jsonb parts "NOT NULL, non-empty array"
    integer parts_schema_version "NOT NULL DEFAULT 1"
    text client_request_id "NULL, 1..128"
    timestamptz created_at "NOT NULL"
  }
  pending_actions {
    uuid id PK
    text owner_id "NOT NULL"
    uuid conversation_id "NULL, composite FK"
    pending_action_type action_type "NOT NULL"
    text resource_type "NOT NULL DEFAULT task"
    uuid resource_id "NOT NULL (non-cascading audit ref)"
    text summary "NOT NULL, 1..500 trimmed"
    jsonb payload "NOT NULL, object"
    pending_action_status status "NOT NULL DEFAULT PENDING"
    timestamptz created_at "NOT NULL"
    timestamptz expires_at "NOT NULL"
    timestamptz resolved_at "NULL"
  }
  agent_runs {
    uuid id PK
    text owner_id "NOT NULL"
    uuid conversation_id "NOT NULL, composite FK"
    text request_id "NOT NULL"
    agent_run_status status "NOT NULL DEFAULT RUNNING"
    integer step_count "NOT NULL DEFAULT 0"
    timestamptz started_at "NOT NULL"
    timestamptz completed_at "NULL"
    text error_code "NULL"
    jsonb usage_summary "NULL"
  }
  tool_executions {
    uuid id PK
    uuid run_id "NOT NULL, composite FK"
    text owner_id "NOT NULL"
    text agent_id "NOT NULL"
    text agent_version "NOT NULL"
    text tool_id "NOT NULL"
    text tool_version "NOT NULL"
    integer step_index "NOT NULL"
    tool_execution_status status "NOT NULL"
    jsonb redacted_args_summary "NOT NULL, object"
    jsonb result_summary "NULL, object"
    text error_code "NULL"
    integer duration_ms "NULL"
    timestamptz created_at "NOT NULL"
  }

  tasks ||--o{ tasks : "parent_task_id (same owner, SET NULL (parent_task_id))"
  conversations ||--o{ messages : "contains (same owner, ON DELETE CASCADE)"
  conversations ||--o{ pending_actions : "contextualizes (same owner, SET NULL (conversation_id))"
  conversations ||--o{ agent_runs : "hosts (same owner, ON DELETE CASCADE)"
  agent_runs ||--o{ tool_executions : "records (same owner, ON DELETE CASCADE)"
```

---

## 3. PostgreSQL Enumerated Types

| Enum Name | Values | Governance Source |
|---|---|---|
| `task_status` | `'TODO'`, `'IN_PROGRESS'`, `'BLOCKED'`, `'COMPLETED'` | `OD-002` |
| `task_priority` | `'LOW'`, `'MEDIUM'`, `'HIGH'`, `'URGENT'` | `OD-004` |
| `message_role` | `'user'`, `'assistant'`, `'system'`, `'tool'` | `src/domain/conversation.ts` |
| `pending_action_type` | `'TASK_DELETE'`, `'TASK_PURGE'` | `OD-003`, `OD-017-05` |
| `pending_action_status` | `'PENDING'`, `'CONFIRMED'`, `'CANCELLED'`, `'EXPIRED'` | `C-2`, `src/domain/pending-action.ts` |
| `agent_run_status` | `'RUNNING'`, `'COMPLETED'`, `'PARTIAL'`, `'FAILED'`, `'CANCELLED'` | `src/domain/agent-run.ts` |
| `tool_execution_status` | `'STARTED'`, `'COMPLETED'`, `'FAILED'` | `src/domain/agent-run.ts` |

---

## 4. Detailed Table Specifications & Constraints

> **Shared Ownership Rule (`OD-021`):** Every table carries `owner_id TEXT NOT NULL` constrained by:
> `CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`.
>
> **Non-UUID Lookup Compatibility (`WP-2E`):** Entity primary keys (`id`) are `UUID PRIMARY KEY DEFAULT gen_random_uuid()`, while API validation (`boundedEntityIdSchema`) allows arbitrary non-control strings up to `128` chars. Drizzle repositories pre-validate UUID format before issuing SQL on `UUID` columns, returning `null` (`404 NOT_FOUND`) instead of leaking PostgreSQL `22P02` errors.

### 4.1 `tasks`
- **Columns:**
  - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
  - `owner_id TEXT NOT NULL`
  - `parent_task_id UUID NULL`
  - `project_id TEXT NULL` *(P1 structural slot per `OD-WP1B-01`; `TEXT` preserves Phase 1 test compatibility with `"proj-1"`/`"proj-2"`)*
  - `title TEXT NOT NULL`
  - `description TEXT NULL`
  - `status task_status NOT NULL DEFAULT 'TODO'`
  - `priority task_priority NOT NULL DEFAULT 'MEDIUM'`
  - `due_at TIMESTAMPTZ NULL`
  - `scheduled_start_at TIMESTAMPTZ NULL`
  - `scheduled_end_at TIMESTAMPTZ NULL`
  - `completed_at TIMESTAMPTZ NULL`
  - `deleted_at TIMESTAMPTZ NULL`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
  - `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
  - `version INTEGER NOT NULL DEFAULT 1`
- **Unique & Check Constraints:**
  - `CONSTRAINT tasks_owner_id_id_uq UNIQUE (owner_id, id)`
  - `CONSTRAINT tasks_owner_id_chk CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`
  - `CONSTRAINT tasks_project_id_chk CHECK (project_id IS NULL OR char_length(btrim(project_id)) BETWEEN 1 AND 128)`
  - `CONSTRAINT tasks_title_chk CHECK (char_length(btrim(title)) BETWEEN 1 AND 200)`
  - `CONSTRAINT tasks_description_chk CHECK (description IS NULL OR char_length(description) <= 10000)`
  - `CONSTRAINT tasks_non_self_parent_chk CHECK (parent_task_id IS NULL OR parent_task_id <> id)`
  - `CONSTRAINT tasks_schedule_order_chk CHECK (scheduled_start_at IS NULL OR scheduled_end_at IS NULL OR scheduled_start_at <= scheduled_end_at)`
  - `CONSTRAINT tasks_completed_at_consistency_chk CHECK ((status = 'COMPLETED' AND completed_at IS NOT NULL) OR (status <> 'COMPLETED' AND completed_at IS NULL))`
  - `CONSTRAINT tasks_version_positive_chk CHECK (version >= 1)`
- **Composite Foreign Key (PostgreSQL 15+):**
  - `CONSTRAINT tasks_parent_same_owner_fk FOREIGN KEY (owner_id, parent_task_id) REFERENCES tasks (owner_id, id) ON DELETE SET NULL (parent_task_id)` (`MATCH SIMPLE`)
  - *Rationale:* Prevents cross-owner parent links at the DB layer and nulls **only** `parent_task_id` on `TASK_PURGE` while preserving `NOT NULL owner_id`. *(Pre-15 fallback if ever required: `ON DELETE RESTRICT` + explicit transaction-scoped nullification / `BEFORE DELETE` trigger.)*

### 4.2 `conversations`
- **Columns:** `id UUID PK`, `owner_id TEXT NOT NULL`, `title TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:**
  - `CONSTRAINT conversations_owner_id_id_uq UNIQUE (owner_id, id)`
  - `CONSTRAINT conversations_owner_id_chk CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`
  - `CONSTRAINT conversations_title_chk CHECK (title IS NULL OR char_length(btrim(title)) BETWEEN 1 AND 200)`

### 4.3 `messages`
- **Columns:** `id UUID PK`, `conversation_id UUID NOT NULL`, `owner_id TEXT NOT NULL`, `role message_role NOT NULL`, `parts JSONB NOT NULL`, `parts_schema_version INTEGER NOT NULL DEFAULT 1`, `client_request_id TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints & Indexes:**
  - `CONSTRAINT messages_owner_id_chk CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`
  - `CONSTRAINT messages_parts_non_empty_array_chk CHECK (jsonb_typeof(parts) = 'array' AND jsonb_array_length(parts) >= 1)`
  - `CONSTRAINT messages_parts_schema_version_chk CHECK (parts_schema_version >= 1)`
  - `CONSTRAINT messages_client_request_id_chk CHECK (client_request_id IS NULL OR char_length(btrim(client_request_id)) BETWEEN 1 AND 128)`
  - `CONSTRAINT messages_conversation_same_owner_fk FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE CASCADE`
  - Partial unique index for reconnect idempotency:
    `CREATE UNIQUE INDEX messages_client_req_idempotency_uq ON messages (owner_id, conversation_id, client_request_id, role) WHERE client_request_id IS NOT NULL;`

### 4.4 `pending_actions`
- **Columns:** `id UUID PK`, `owner_id TEXT NOT NULL`, `conversation_id UUID NULL`, `action_type pending_action_type NOT NULL`, `resource_type TEXT NOT NULL DEFAULT 'task'`, `resource_id UUID NOT NULL`, `summary TEXT NOT NULL`, `payload JSONB NOT NULL`, `status pending_action_status NOT NULL DEFAULT 'PENDING'`, `created_at TIMESTAMPTZ NOT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `resolved_at TIMESTAMPTZ NULL`.
- **Constraints:**
  - `CONSTRAINT pending_actions_owner_id_chk CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`
  - `CONSTRAINT pending_actions_resource_type_chk CHECK (resource_type = 'task')`
  - `CONSTRAINT pending_actions_summary_chk CHECK (char_length(btrim(summary)) BETWEEN 1 AND 500)`
  - `CONSTRAINT pending_actions_payload_obj_chk CHECK (jsonb_typeof(payload) = 'object')`
  - `CONSTRAINT pending_actions_expiry_order_chk CHECK (expires_at > created_at)`
  - `CONSTRAINT pending_actions_resolved_consistency_chk CHECK ((status = 'PENDING' AND resolved_at IS NULL) OR (status <> 'PENDING' AND resolved_at IS NOT NULL))`
  - `CONSTRAINT pending_actions_conversation_same_owner_fk FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE SET NULL (conversation_id)` (`MATCH SIMPLE`)
  - **Audit Survival Guarantee:** `resource_id` intentionally has **no** cascading or restricting FK to `tasks(id)` so `TASK_PURGE` can delete the `tasks` row while retaining the `CONFIRMED` `pending_actions` audit record.

### 4.5 `agent_runs`
- **Columns:** `id UUID PK`, `owner_id TEXT NOT NULL`, `conversation_id UUID NOT NULL`, `request_id TEXT NOT NULL`, `status agent_run_status NOT NULL DEFAULT 'RUNNING'`, `step_count INTEGER NOT NULL DEFAULT 0`, `started_at TIMESTAMPTZ NOT NULL`, `completed_at TIMESTAMPTZ NULL`, `error_code TEXT NULL`, `usage_summary JSONB NULL`.
- **Constraints:**
  - `CONSTRAINT agent_runs_owner_id_id_uq UNIQUE (owner_id, id)`
  - `CONSTRAINT agent_runs_owner_id_chk CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`
  - `CONSTRAINT agent_runs_request_id_chk CHECK (char_length(btrim(request_id)) >= 1)`
  - `CONSTRAINT agent_runs_step_count_chk CHECK (step_count >= 0)`
  - `CONSTRAINT agent_runs_completed_consistency_chk CHECK ((status = 'RUNNING' AND completed_at IS NULL) OR (status <> 'RUNNING' AND completed_at IS NOT NULL))`
  - `CONSTRAINT agent_runs_usage_summary_chk CHECK (usage_summary IS NULL OR jsonb_typeof(usage_summary) = 'object')`
  - `CONSTRAINT agent_runs_conversation_same_owner_fk FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE CASCADE`

### 4.6 `tool_executions`
- **Columns:** `id UUID PK`, `run_id UUID NOT NULL`, `owner_id TEXT NOT NULL`, `agent_id TEXT NOT NULL`, `agent_version TEXT NOT NULL`, `tool_id TEXT NOT NULL`, `tool_version TEXT NOT NULL`, `step_index INTEGER NOT NULL`, `status tool_execution_status NOT NULL`, `redacted_args_summary JSONB NOT NULL`, `result_summary JSONB NULL`, `error_code TEXT NULL`, `duration_ms INTEGER NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints:**
  - `CONSTRAINT tool_executions_owner_id_chk CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`
  - `CONSTRAINT tool_executions_step_index_chk CHECK (step_index >= 0)`
  - `CONSTRAINT tool_executions_duration_ms_chk CHECK (duration_ms IS NULL OR duration_ms >= 0)`
  - `CONSTRAINT tool_executions_args_obj_chk CHECK (jsonb_typeof(redacted_args_summary) = 'object')`
  - `CONSTRAINT tool_executions_result_obj_chk CHECK (result_summary IS NULL OR jsonb_typeof(result_summary) = 'object')`
  - `CONSTRAINT tool_executions_run_same_owner_fk FOREIGN KEY (owner_id, run_id) REFERENCES agent_runs (owner_id, id) ON DELETE CASCADE`

---

## 5. Index Strategy (Measured Access Paths)

| Table | Index Definition | Target Query / Operation |
|---|---|---|
| `tasks` | `(owner_id, created_at DESC, id ASC) WHERE deleted_at IS NULL` | Default `all`/`pending` list & cursor pagination |
| `tasks` | `(owner_id, deleted_at, status, updated_at DESC, id ASC)` | `completed`, `trash`, `status` filter, `updatedAt` sort |
| `tasks` | `(owner_id, due_at ASC NULLS LAST, id ASC) WHERE deleted_at IS NULL` | `dueAt ASC` sort (`NULLS LAST` parity), `today`/`upcoming` |
| `tasks` | `(owner_id, due_at DESC NULLS LAST, id ASC) WHERE deleted_at IS NULL` | `dueAt DESC` sort (`NULLS LAST` parity) |
| `tasks` | `(owner_id, scheduled_start_at) WHERE deleted_at IS NULL AND scheduled_start_at IS NOT NULL` | `today`/`upcoming` scheduled window & `inbox` exclusion |
| `tasks` | `(owner_id, parent_task_id) WHERE parent_task_id IS NOT NULL` | Subtask / parent lookup & cascade nullification |
| `conversations` | `(owner_id, updated_at DESC, id ASC)` | `listConversations` cursor pagination |
| `messages` | `(owner_id, conversation_id, created_at ASC, id ASC)` | Chronological bounded message history (`listMessages`) |
| `messages` | `UNIQUE (owner_id, conversation_id, client_request_id, role) WHERE client_request_id IS NOT NULL` | `appendMessage` idempotency |
| `pending_actions` | `(owner_id, status, expires_at)` | Confirmation lookup & retention/expiry scans |
| `agent_runs` | `(owner_id, conversation_id, started_at DESC)` | Run lookup by conversation |
| `tool_executions` | `(owner_id, run_id, step_index ASC, created_at ASC)` | `listToolExecutionsByRun` ordered trace reads |
