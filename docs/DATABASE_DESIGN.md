# Database Design Document
## TO-DO — Supabase PostgreSQL + Drizzle ORM

**Version:** 1.0 design baseline  
**Status:** Conceptual model; physical schema requires review and approval  
**Implementation phase:** Phase 2 — Database Development

---

## 1. Purpose and database principles

This document defines the database design direction for TO-DO. It is intentionally a design artifact before database implementation. Do not create production migrations from this document until the schema, constraints, and migration plan are reviewed and approved.

Approved technology:
- Supabase PostgreSQL.
- Drizzle ORM.
- Drizzle Kit for schema migrations.
- TypeScript strict.
- Server-side repositories/services only.

Principles:
1. PostgreSQL is the durable source of truth for persisted application data.
2. Application services own business rules.
3. Repositories own SQL/Drizzle access.
4. Agents and frontend never access the database directly.
5. Every user-owned entity carries an ownership boundary.
6. Foreign keys and constraints enforce data integrity.
7. Timestamps use timezone-aware storage.
8. Migrations are versioned, reviewed, and committed.
9. Separate Supabase projects/databases for local development, staging/preview, and production.
10. Do not reuse local development data infrastructure for production.

## 2. Environment strategy

| Environment | Database |
|---|---|
| Local development | Dedicated Supabase development project/database |
| Staging/preview | Separate Supabase project/database |
| Production | Separate Supabase project/database |

The application and development tools run locally. Supabase is used as the database service for local development. The user has not approved installing/running local PostgreSQL as the local database.

Do not inspect, print, or expose `.env` files or secret values. Configuration code and required environment variable names may be reviewed; secret presence may be checked without revealing values.

Candidate environment variable names:
- `DATABASE_URL`
- `DATABASE_URL_TEST` or an equivalent isolated test database setting
- Provider-specific database connection variables only if the selected deployment setup requires them.

Use pooled connections for server runtime where appropriate and a direct connection for migrations when required by Supabase/Drizzle. Verify current provider guidance before implementation.

## 3. Conceptual entities

The product scope implies the following entity groups. Exact table names and field definitions are not frozen.

### 3.1 Core ownership and task entities
- User ownership reference (even while authentication is deferred).
- Task.
- Project.
- Category.
- Tag.
- Task-tag association.
- Subtask (may be modeled as self-referencing task or separate table; decision required).
- Checklist.
- Checklist item.
- Recurrence definition or recurrence metadata.
- Trash/deletion metadata if trash/restore is supported.

### 3.2 Planning and reminder entities
- Schedule entry or scheduled task metadata.
- Reminder.
- Reminder delivery/attempt record if notifications are implemented.
- Recurrence execution/occurrence record if durable recurrence generation requires it.

### 3.3 Goals and habits
- Goal.
- Goal progress/event.
- Habit.
- Habit log/occurrence.

### 3.4 AI and conversation entities
- Conversation.
- Message.
- Agent run/execution.
- Agent activity/delegation event.
- Tool execution record.
- Pending action/confirmation.
- Approved memory/preference record.

### 3.5 Operational entities (as needed)
- Idempotency record.
- Background job/outbox record.
- Audit/security event.

Not every conceptual entity must become a table in the first migration. Add tables in the phase and feature where they are required.

## 4. Candidate core schema

### 4.1 Task
Candidate fields:
- `id` UUID primary key.
- `owner_id` text/UUID ownership key (type must align with future auth provider).
- `project_id` nullable FK.
- `category_id` nullable FK.
- `parent_task_id` nullable self-FK if subtasks use a hierarchy.
- `title` bounded non-null text.
- `description` nullable text.
- `status` or `completed` representation (choose one consistent model).
- `priority` enum: `LOW`, `MEDIUM`, `HIGH`, `URGENT`.
- `due_at` timestamptz nullable.
- `scheduled_start_at` / `scheduled_end_at` nullable if scheduling needs distinct semantics.
- `completed_at` nullable.
- `deleted_at` nullable if soft-delete/trash is selected.
- `created_at`, `updated_at` timestamptz.
- `version` integer for optimistic concurrency if selected.

Constraints:
- Owner required.
- Valid priority/status.
- Parent task must belong to same owner.
- Project/category relationship must not cross owner boundaries.
- Validate date ordering where relevant.
- Define behavior for deleting/archiving a project with associated tasks.

### 4.2 Project
Candidate fields:
- `id`, `owner_id`, `name`, `description`, `status`, `color/icon` only if approved by design, timestamps, archived timestamp.
- Unique constraints should be owner-scoped where product semantics require.
- Project ownership must match associated task ownership.

### 4.3 Category and Tag
Candidate fields:
- `id`, `owner_id`, `name`, optional presentation metadata, timestamps.
- Tag association table with task ID, tag ID, owner scope or equivalent integrity enforcement.
- Define duplicate naming and deletion behavior.

### 4.4 Subtasks and checklist
Decision options:
- Subtasks as tasks with `parent_task_id`, or a separate `subtasks` table.
- Checklist and checklist item tables if checklist behavior differs from task hierarchy.
Choose one model and document cascade/reparent rules before migrations.

### 4.5 Conversations and messages
Conversation candidate:
- `id` UUID.
- `owner_id`.
- `title` nullable.
- `created_at`, `updated_at`.

Message candidate:
- `id` UUID.
- `conversation_id` FK.
- `owner_id` (optional denormalized ownership guard; decide).
- `role` enum or constrained text.
- `parts` JSONB for text/tool-call/tool-result structured message parts.
- `created_at`.

Indexes:
- Conversation `(owner_id, updated_at DESC)`.
- Message `(conversation_id, created_at)`.

The original SRS reference proposed storing AI SDK message parts as JSONB to tolerate SDK message-part changes. Validate and version the serialized format at the application boundary.

### 4.6 Pending actions
Candidate fields:
- `id` UUID.
- `owner_id`.
- `conversation_id` nullable FK.
- `action_type`.
- `resource identifiers`.
- `payload` JSONB (validated server-side; avoid unnecessary sensitive fields).
- `status`: `PENDING`, `CONFIRMED`, `CANCELLED`, `EXPIRED`.
- `created_at`, `expires_at`, `resolved_at`.
- Optional idempotency/confirmation token hash if required.

A pending action is single-use, owner-bound, expiring, and must be revalidated before execution. The original requirements discussed a 10-minute default expiry; retain as candidate default pending approval.

### 4.7 Agent runs and tool executions
Candidate `agent_runs`:
- `id`, `owner_id`, `conversation_id`, `status`, `started_at`, `completed_at`, safe error code, usage summary.

Candidate `tool_executions`:
- `id`, `run_id`, `owner_id`, `agent_id`, `tool_id`, `step_index`, safe arguments summary/JSONB, result summary/JSONB, status, duration, created timestamp.

Define retention and redaction. Avoid logging full private prompts/task text by default.

### 4.8 Goals and habits
Goal candidate:
- `id`, `owner_id`, title, description, target definition, status, start/end dates, timestamps.

Habit candidate:
- `id`, `owner_id`, title, schedule/frequency definition, timezone, status, timestamps.

Habit log candidate:
- `id`, `habit_id`, `owner_id`, occurrence date/time, completion state, note if approved.

Progress/event tables may be required for auditable goal tracking. Exact calculations and cadence semantics are TBD.

### 4.9 Reminders and scheduling
Reminder candidate:
- `id`, `owner_id`, task reference nullable, scheduled time, timezone, status, delivery configuration, timestamps.

If reminders are executed asynchronously, use durable job/outbox semantics and idempotent delivery attempts. The job technology is not selected.

## 5. Ownership and isolation strategy

- Every user-owned row must be associated with an owner key.
- All repository queries include owner scoping.
- Cross-owner foreign key relationships must be prevented.
- Conversation IDs are checked against owner before message history is loaded.
- Tool schemas do not accept owner IDs.
- Owner identity is injected server-side.
- Authentication is deferred, but schema and service design must support future real user IDs.
- Production multi-user use is not permitted before authentication and isolation validation.

Row Level Security (RLS) strategy must be designed carefully. If the application connects using a privileged server credential, RLS may not protect against application mistakes by itself. Prefer defense in depth: application-level owner scoping, restricted database roles/credentials, and RLS policies compatible with the chosen server identity propagation. Never expose service-role secrets to the client.

## 6. Indexing strategy

Candidate indexes:
- Tasks `(owner_id, status/completed)`.
- Tasks `(owner_id, due_at)`.
- Tasks `(owner_id, priority)`.
- Tasks `(owner_id, project_id)`.
- Tasks `(owner_id, updated_at DESC)`.
- Conversations `(owner_id, updated_at DESC)`.
- Messages `(conversation_id, created_at)`.
- Reminders `(status, scheduled_at)` for worker scans, if applicable.
- Habit logs `(habit_id, occurrence_at)`.
- Tool executions `(run_id, step_index)`.

Add indexes based on measured query patterns; avoid indexing every field.

## 7. Transactions and consistency

Use transactions for:
- Creating a pending action and its related audit/trace metadata when required.
- Confirming an action and mutating the resource exactly once.
- Multi-record task/project operations.
- Recurrence occurrence creation and job state updates.
- Conversation/message persistence where partial persistence would create inconsistency.

Use optimistic concurrency/versioning where simultaneous edits could overwrite each other. Define idempotency for retries and webhook/job re-delivery.

## 8. Migrations

- Drizzle schema is the source for generated migrations, subject to review.
- Generate migration files with Drizzle Kit.
- Commit migration SQL.
- Never edit applied migrations in place; create a forward migration.
- Review destructive changes carefully.
- Test migrations against an isolated test database.
- Maintain a documented migration head and rollback/recovery approach.
- Production migrations require a release plan and backup/restore consideration.

## 9. Backup, recovery, retention, deletion

Define before production:
- Backup schedule and retention.
- Point-in-time recovery availability and operational procedure.
- Data export and deletion policy.
- Conversation and tool trace retention.
- Memory retention and deletion.
- Soft-delete/trash retention and permanent purge.
- Legal/privacy obligations applicable to target markets.

These policies are not finalized in the current product baseline.

## 10. Database phase acceptance

Phase 2 is complete only when:
1. Approved schema and ERD exist.
2. Drizzle schema matches approved design.
3. Migrations apply cleanly to the dedicated development and test databases.
4. Repository integration tests pass against PostgreSQL.
5. Ownership and foreign-key isolation tests pass.
6. Transactions and idempotency-sensitive flows are verified.
7. Indexes and query plans for critical paths are reviewed.
8. Separate environment database configuration is validated without exposing secrets.
9. Migration and recovery procedures are documented.
10. Product Owner approves the database phase.

## 11. Open decisions

- Owner key type and future auth mapping.
- Exact table names and field types.
- Task status model vs boolean completion.
- Subtask model.
- Trash/restore and permanent delete semantics.
- Project/category/tag deletion and cascade policy.
- Recurrence representation and occurrence generation.
- Scheduler/outbox/job mechanism.
- RLS and database role design.
- JSONB message format/versioning.
- Agent/tool trace retention and redaction.
- Memory retention and deletion.
- Backup and recovery targets.
