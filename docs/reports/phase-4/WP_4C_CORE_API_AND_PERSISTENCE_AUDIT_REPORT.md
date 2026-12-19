# KARYA — WP-4C CORE API & PERSISTENCE AUDIT REPORT

**Work Package:** `WP-4C` — Core API & Persistence Completion (Read-Only Audit)  
**Phase:** Phase 4 — System Integration & Release Validation  
**Date:** 2026-12-19  
**Starting Commit:** `ff2812c` (`ff2812cc3a5af72fc87694d7d67535a8d5c63786`) on branch `main`  
**Prior Gate Status:** `WP-4B` formally accepted (`PASS WITH DEFERRED ITEMS`, CI Run `50507996721` SUCCESS)  
**Mode:** Strictly Read-Only (Zero code, schema, migration, `.env*`, dependency, or Git modifications)

---

## 1. Read-Only Audit Scope & Inspected Modules

| Layer | Exact Files Inspected |
|---|---|
| **Git Baseline** | Branch `main`, HEAD `ff2812c`, `77` pre-existing tracked modifications/deletions (prior docs reorganization & tracking docs preserved untouched) |
| **Database Schema** | `src/repositories/drizzle/schema.ts` (lines 1–200), `drizzle/0000_p0_core_schema.sql`, `drizzle/0001_pg15_composite_fk_and_rls.sql` |
| **Domain / Repos** | `src/repositories/task-repository.ts` |
| **Validation / API** | `src/validation/api.ts` (lines 1–120), `src/app/api/tasks/route.ts` |
| **Frontend Hooks / UI** | `src/lib/frontend/hooks/use-tasks.ts`, `src/lib/frontend/api-client.ts`, `src/lib/frontend/v2-presentation-state.ts`, `src/components/organization/list-workspace.tsx`, `src/components/organization/sticky-wall-workspace.tsx`, `src/components/layout/karya-app-shell.tsx` (lines 75–140) |

---

## 2. Existing Database Tables & Relationships

Current P0 PostgreSQL schema (`drizzle/0000` + `0001`) contains **6 tables**, all protected by `ENABLE + FORCE ROW LEVEL SECURITY` scoped to `app_runtime` via `app.current_owner_id`:

| Table | Relevant Columns / FKs | Gaps vs. `WP-4C` |
|---|---|---|
| `tasks` | `id UUID PK`, `owner_id TEXT`, `parent_task_id UUID` (composite FK `ON DELETE SET NULL`), **`project_id TEXT NULL`** (`char_length(btrim(project_id)) BETWEEN 1 AND 128`), `status`, `priority`, `due_at`, `scheduled_start_at`, `scheduled_end_at`, `deleted_at`, `version` | **Missing:** `lists` table/metadata relationship, `tags`/`task_tags` tables, and **no index** on `(owner_id, project_id)` for filtered list queries |
| `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions` | Existing P0 agent/audit tables | Unrelated to `WP-4C` (preserve intact) |
| `lists` | **Does not exist** | Needed for durable custom List name, color token, sort order, ownership, and persistence |
| `tags` | **Does not exist** | Needed for durable Tag name, color token, ownership, and filtering |
| `task_tags` | **Does not exist** | Needed for owner-scoped M:N task-to-tag associations with same-owner composite FKs |
| `sticky_notes` | **Does not exist** | Needed for durable Sticky Wall note title, content, color token, sort order, and ownership |

---

## 3. Current API & Frontend Behaviour

| Capability | Current Behaviour | Confirmed Gap |
|---|---|---|
| **Task Listing (`GET /api/tasks`)** | Already supports **cursor-based pagination** (`cursor`, `limit` `1..100`, returns `nextCursor` + `totalCount`) and filters: `view`, `status`, `excludeCompleted`, `priority`, `search`, `dueBefore`, `dueAfter`, `parentTaskId`, `sortBy`, `sortOrder` (`src/validation/api.ts:86-99`). | **Missing `projectId` & `tagId` query filters.** Also `limit` max is `100`, and frontend hooks do not expose `"Load more"` cursor pagination. |
| **List Views (`/lists/[listId]`)** | `ListWorkspace` calls `useTaskList({ view: "all", limit: 100 })` and filters `t.projectId === listId` client-side (`list-workspace.tsx:21-29`). Reads metadata only from `SEEDED_V2_LISTS`. | **Tasks >100 silently disappear.** Custom lists lose name & color metadata on navigation/refresh. Zero CRUD APIs for lists. |
| **Sidebar Counts (`KaryaAppShell`)** | Calls `useTaskList({ view: "all", limit: 100 })` (`karya-app-shell.tsx:105`) and computes `today`, `upcoming`, `inbox`, `byList` client-side. | Counts silently drift inaccurately whenever an owner has >100 active tasks. |
| **Tags & Labels** | In-memory `useState(SEEDED_V2_TAGS)` inside `karya-app-shell.tsx:89` and `task-detail-panel.tsx:51`. Zero `localStorage`, zero API calls. | All created tags and task-tag associations vanish on page reload. Zero tag filtering on `GET /api/tasks`. |
| **Sticky Wall (`/sticky-wall`)** | In-memory `useState(SEEDED_STICKY_NOTES)` inside `sticky-wall-workspace.tsx:17`. `"Turn into task"` calls real `POST /api/tasks`. | All added/edited/deleted sticky notes vanish on page reload. Note editing/update and ordering are not persisted. |

---

## 4. Identified Gaps Summary

1. **`GAP-4C-01` (High — `ISS-4A-02`):** No PostgreSQL tables, Drizzle schemas, repositories, services, or REST APIs for **Lists** (`lists`).
2. **`GAP-4C-02` (High — `ISS-4A-02`):** No PostgreSQL tables, repositories, services, or REST APIs for **Tags** (`tags`) and **Task-Tag associations** (`task_tags`).
3. **`GAP-4C-03` (High — `ISS-4A-02`):** No PostgreSQL table, repository, service, or REST APIs for **Sticky Wall** (`sticky_notes`).
4. **`GAP-4C-04` (High — `ISS-4A-03`):** `GET /api/tasks`, `TaskListQuery`, and `buildTaskQueryString()` lack server-side **`projectId`** (and **`tagId`**) filtering, and `tasks` lacks an index on `(owner_id, project_id)` for active tasks.
5. **`GAP-4C-05` (High — `ISS-4A-03`):** Frontend views (`ListWorkspace`, `TaskListWorkspace`, `CalendarWorkspace`, `KaryaAppShell`) cap task fetches at `limit: 100` without consuming `nextCursor` pagination, silently dropping tasks beyond page 1 and skewing sidebar counts.
6. **`GAP-4C-06` (Medium — Ownership):** `tasks.project_id` is currently an unconstrained `TEXT` slot (`1..128` chars) with no check against owner-owned `lists` metadata (backward compatibility with Phase 1 arbitrary `projectId` strings must be preserved or carefully bridged — see plan §4).

---

## 5. Risks & Constraints

- **Backward Compatibility (`tasks.project_id`):** Existing Phase 1/2 tests and `OD-WP1B-01` allow arbitrary non-UUID `project_id` strings (`"work"`, `"personal"`, `"ideas"`, or test IDs) on `tasks`. **Adding a hard FK from `tasks.project_id` to a new `lists.id UUID` table would break existing Phase 1/2 tests and data.** Recommended safe design: give `lists` a `slug`/`id TEXT` composite key `(owner_id, id)` seeded lazily or opt-in on first fetch, OR validate optional ownership softly without breaking existing `tasks.project_id` values!
- **RLS & Least-Privilege (`WP-4B`):** Every new table must enable **`ENABLE + FORCE ROW LEVEL SECURITY`**, revoke `PUBLIC`/`anon`/`authenticated`, grant DML **only** to `app_runtime`, and use composite `(owner_id, ...)` foreign keys so cross-owner references are impossible even at the DB layer.
- **No Unapproved UI Redesign:** Keep all existing Phase 3 V2 visual styling, colors, and layouts intact while replacing in-memory presentation state with SWR-backed API hooks.
- **No `localStorage` Substitute:** Per PO directive, all durable persistence goes through PostgreSQL + APIs.
