# KARYA — WP-4C IMPLEMENTATION PLAN (CORE API & PERSISTENCE)

**Work Package:** `WP-4C` — Core API & Persistence Completion  
**Phase:** Phase 4 — System Integration & Release Validation  
**Date:** 2026-12-19  
**Baseline Commit:** `ff2812c` (`main`)  
**Status:** **AWAITING PRODUCT OWNER APPROVAL (Zero implementation started)**

---

## 1. Proposed Database Schema & Forward Migration (`drizzle/0002_wp4c_lists_tags_sticky_notes.sql`)

All 4 new tables preserve PostgreSQL `17` compatibility, `ENABLE + FORCE ROW LEVEL SECURITY`, `PUBLIC`/`anon`/`authenticated` revocations, DML-only grants to `app_runtime`, and owner-scoped `app.current_owner_id` fail-closed policies:

| Table | Columns | Constraints / Indexes |
|---|---|---|
| `lists` | `id TEXT NOT NULL`, `owner_id TEXT NOT NULL`, `name TEXT NOT NULL`, `color TEXT NOT NULL`, `sort_order INTEGER NOT NULL DEFAULT 0`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` | `PRIMARY KEY (owner_id, id)` (preserves `"personal"`, `"work"`, `"ideas"` & custom slugs!), `CHECK owner_id ~ '^[A-Za-z0-9._:-]{1,128}$'`, `CHECK color IN ('coral','cyan','yellow','peach','lavender','green')`, `CHECK char_length(btrim(name)) BETWEEN 1 AND 80`, index `(owner_id, sort_order, created_at)` |
| `tags` | `id UUID DEFAULT gen_random_uuid() PK`, `owner_id TEXT NOT NULL`, `name TEXT NOT NULL`, `color TEXT NOT NULL`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` | `UNIQUE (owner_id, id)`, `UNIQUE (owner_id, lower(name))`, `CHECK color IN (...)`, `CHECK char_length(btrim(name)) BETWEEN 1 AND 60` |
| `task_tags` | `owner_id TEXT NOT NULL`, `task_id UUID NOT NULL`, `tag_id UUID NOT NULL`, `created_at TIMESTAMPTZ` | `PRIMARY KEY (owner_id, task_id, tag_id)`, composite FK `(owner_id, task_id) -> tasks(owner_id, id) ON DELETE CASCADE`, composite FK `(owner_id, tag_id) -> tags(owner_id, id) ON DELETE CASCADE`, index `(owner_id, tag_id)` |
| `sticky_notes` | `id UUID DEFAULT gen_random_uuid() PK`, `owner_id TEXT NOT NULL`, `title TEXT NOT NULL`, `content TEXT NOT NULL`, `color TEXT NOT NULL`, `sort_order INTEGER NOT NULL DEFAULT 0`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` | `UNIQUE (owner_id, id)`, `CHECK char_length(btrim(title)) BETWEEN 1 AND 120`, `CHECK char_length(content) <= 5000`, `CHECK color IN (...)`, index `(owner_id, sort_order, created_at)` |
| **Index on `tasks`** | `tasks_owner_active_project_idx` | Partial index on `tasks (owner_id, project_id, created_at DESC, id ASC) WHERE deleted_at IS NULL AND project_id IS NOT NULL` |

**Compatibility Choice (Safe):** Does **not** add a breaking hard FK from `tasks.project_id` to `lists.id` so existing Phase 1/2 tasks with arbitrary `projectId` strings remain 100% compatible. Instead, deleting a list clears `project_id` on that owner's matching tasks atomically inside `UnitOfWork` (or offers explicit null-out).

---

## 2. Backend Layers to Add (Strict Architecture Boundaries)

1. **Domain (`src/domain/`):**
   - `lists.ts`, `tags.ts`, `sticky-notes.ts` (pure types, pastel token enum, invariants).
2. **Repositories (`src/repositories/`):**
   - Interfaces: `list-repository.ts`, `tag-repository.ts`, `sticky-note-repository.ts`.
   - Implementations: `in-memory/` (for offline `STORAGE_MODE=memory` CI parity) + `drizzle/` (for PostgreSQL `STORAGE_MODE=postgres`).
   - Update `task-repository.ts` (`TaskListQuery`) with optional `projectId?: ProjectId | null` and `tagId?: string`.
3. **Validation (`src/validation/`):**
   - `organization.ts` (strict Zod schemas for Lists, Tags, Task-Tag attachment, Sticky Notes).
   - Extend `api.ts` (`rawTaskListQueryHttpSchema` + `rawPendingTasksQueryHttpSchema`) with `projectId` and `tagId` query params.
4. **Services (`src/services/`):**
   - `list-service.ts`, `tag-service.ts`, `sticky-note-service.ts` wired into `storage-runtime.ts` and `in-memory-runtime.ts`.
   - Default seeding helper: `GET /api/lists` lazily seeds `Personal`, `Work`, `Ideas` for a new owner only when zero lists exist (or only if PO prefers explicit empty state — confirm below).
   - Update `task-service.ts` to pass `projectId` and `tagId` down to `taskRepository.list(...)`.

---

## 3. API Endpoints to Add / Update

All routes use `withAuthenticatedApi` (server-side identity, correlation ID, Zod validation, standardized envelopes):

- **Updated:** `GET /api/tasks` — add server-side `projectId` (supports `"null"` for unassigned) and `tagId` filtering + existing cursor pagination (`cursor`, `limit`, `nextCursor`, `totalCount`).
- **Lists:**
  - `GET /api/lists`, `POST /api/lists`
  - `PATCH /api/lists/[listId]`, `DELETE /api/lists/[listId]`
- **Tags & Task-Tag Associations:**
  - `GET /api/tags`, `POST /api/tags`
  - `PATCH /api/tags/[tagId]`, `DELETE /api/tags/[tagId]`
  - `GET /api/tasks/[taskId]/tags`, `POST /api/tasks/[taskId]/tags`, `DELETE /api/tasks/[taskId]/tags/[tagId]`
- **Sticky Wall:**
  - `GET /api/sticky-notes`, `POST /api/sticky-notes`
  - `PATCH /api/sticky-notes/[noteId]`, `DELETE /api/sticky-notes/[noteId]`

---

## 4. Frontend Wiring (Zero Visual Redesign)

- Update `src/lib/frontend/api-client.ts` & `src/lib/frontend/types.ts` with typed List/Tag/StickyNote clients and `projectId`/`tagId` query params.
- Add SWR hooks: `useLists()`, `useTags()`, `useTaskTags(taskId)`, `useStickyNotes()`, and `usePaginatedTaskList()` (accumulates pages via `nextCursor` with deduplication by `task.id` + explicit `"Load more"` button).
- Update (layout/styling unchanged):
  - `src/components/layout/karya-app-shell.tsx` (persistent Lists & Tags CRUD; keep counts accurate beyond 100 tasks using server pagination or summary counts).
  - `src/components/organization/list-workspace.tsx` (server-side `projectId` filter + custom list metadata + pagination).
  - `src/components/organization/sticky-wall-workspace.tsx` (persistent CRUD, inline edit, ordering, delete, `"Turn into task"`).
  - `src/components/tasks/task-detail-panel.tsx` (real task-tag attach/detach).
- Update `package.json` `scripts.format:check` allowlist explicitly for every new TS file.

---

## 5. Testing Strategy

1. **Unit tests:** Zod schemas, in-memory repository parity, service ownership & validation.
2. **API integration tests:** Full CRUD for Lists, Tags, Task-Tags, Sticky Notes; `projectId` & `tagId` filtering; cursor pagination across >100 tasks (no duplicates, no missing rows, invalid cursor → `400`).
3. **PostgreSQL 17 CI tests (isolated container):** Add `0002_wp4c_lists_tags_sticky_notes.sql` to `.github/workflows/ci.yml`, verify `FORCE RLS` on all **10** tables, multi-user isolation (`ownerA` cannot read/modify `ownerB`'s lists/tags/notes/task-tags), persistence across new client connections, and `app_runtime` least-privilege checks.
4. **Regression tests:** `npm run check`, `npx next build --webpack`, and affected frontend unit tests.

---

## 6. Product Owner Decisions Requested Before Implementation

1. **Default List Seeding:** Should `GET /api/lists` automatically seed `Personal`, `Work`, and `Ideas` for an owner with zero lists (matching V2 preview UX), or start empty?
2. **`tasks.project_id` Deletion Rule:** When a custom list is deleted, should we **(A)** null out `tasks.project_id` for that owner's tasks inside the same transaction (recommended, preserves tasks), or **(B)** block deletion while tasks reference it?
3. **Scope Approval:** Approve executing `WP-4C` implementation including migration `0002_wp4c_lists_tags_sticky_notes.sql` and updating `.github/workflows/ci.yml` to apply `0002` in the isolated PG 17 CI container?

**Stop Gate Active.** Zero implementation files modified. Waiting for explicit PO approval to begin `WP-4C` implementation.
