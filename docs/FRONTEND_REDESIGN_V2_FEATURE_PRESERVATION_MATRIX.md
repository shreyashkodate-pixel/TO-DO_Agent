# KARYA — FRONTEND REDESIGN V2 FEATURE PRESERVATION MATRIX

**Document Status:** Awaiting Product Owner Approval  
**Date:** 2026-12-18  
**Scope:** Complete mapping of every existing Karya capability, route, API integration, AI agent, voice feature, and security boundary into the V2 Redesign.

---

## 1. Productivity Views & Routes

| Existing Route / View | Status in V2 | V2 Route | V2 Component / Presentation | Backend / Data Source |
|---|---|---|---|---|
| `/` (`DashboardOverview`) | **Replaced** | `/` (Today Default) | `Today` workspace per Uizard `Today (Default)` & `karya_interactive_preview.html` | `GET /api/tasks?view=today` + `GET /api/tasks/pending` |
| `/today` | **Rebuilt** | `/today` | `Today` view (`Today [count]`, `+ Add New Task`, `52px` rows, inline metadata) | `GET /api/tasks?view=today` |
| `/upcoming` | **Rebuilt** | `/upcoming` | Uizard `Upcoming [count]`: `Today` full-width card + `Tomorrow` & `This Week` 2-col cards | `GET /api/tasks?view=upcoming` |
| `/inbox` | **Rebuilt** | `/inbox` | Minimalist Inbox task list + `+ Add New Task` | `GET /api/tasks?view=inbox` |
| `/tasks` | **Rebuilt** | `/tasks` | All Tasks view with search, filter, sort controls | `GET /api/tasks?view=all` |
| `/timeline` | **Rebuilt** | `/timeline` | Minimalist chronological schedule projection (`dueAt` / `scheduledStartAt`) | `GET /api/tasks?view=all` |
| `/completed` | **Rebuilt** | `/completed` | Completed tasks list with strike-through check & Reopen action | `GET /api/tasks?view=completed` |
| `/trash` | **Rebuilt** | `/trash` | Soft-deleted tasks with Restore & `TASK_PURGE` confirmation modal | `GET /api/tasks?view=trash` |
| *(New per Reference)* | **Added** | `/calendar` | Uizard `Calendar`: `Day | Week | Month` segmented control, `< >` nav, current-time line, `Add Event` | `GET /api/tasks` (`dueAt`, `scheduledStartAt`, `scheduledEndAt`) + `POST /api/tasks` |
| *(New per Reference)* | **Added** | `/sticky-wall` | Uizard `Sticky Wall`: 3-col pastel note cards + `+` add note + "Turn into task" | Owner-scoped client store (`localStorage`) + `POST /api/tasks` |
| *(New per Reference)* | **Added** | `/lists/[listId]` | Uizard `Work` / `Personal` / `List 1`: filtered task list + inline `+ Add New List` (8 color swatches) | `Task.projectId` via `/api/tasks` + owner-scoped list registry |
| *(New per Reference)* | **Added** | `/settings` | Minimalist Settings: Voice preferences, Sensory/Reduced-motion, Local Dev Identity status | Client preferences + `/api/ready` |

---

## 2. Core Task Management & Business Rules

| Feature | Existing Implementation | V2 Preservation Mapping | API / Service Preserved |
|---|---|---|---|
| Create Task | `TaskCreateForm` / `QuickCreateDialog` | Inline `+ Add New Task` row + top-bar `+ Add task` + Calendar `Add Event` | `POST /api/tasks` (`TaskService.create`) |
| Edit Task | `ExpandedTaskCard` inline accordion | Uizard **Contextual Right-Side Task Panel** (`300px`, Title, Description, List, Due Date, Priority, Tags, Subtasks, `Save changes`) | `PATCH /api/tasks/[taskId]` (`TaskService.update`) |
| Complete / Reopen | `TaskRow` button | Circular checkbox (`17px` / `44px` touch target) with muted green `#9bb9a4` check state | `POST /api/tasks/[taskId]/complete` & `/reopen` |
| Soft Delete & Restore | `TaskRow` delete / `Trash` restore | Panel `Delete Task` button -> soft delete to `/trash`; `/trash` Restore button | `DELETE /api/tasks/[taskId]` & `POST .../restore` |
| Permanent Purge (`TASK_PURGE`) | `PurgeConfirmationModal` | V2 minimalist `PurgeConfirmationModal` (`POST .../purge` -> `202` -> `POST /api/confirmations/[id]/confirm`) | `ConfirmationService` + `TaskService.purge` |
| Subtasks (`parentTaskId`) | `Task.parentTaskId` | Panel `Subtasks:` section (`+ Add New Subtask`, subtask checkboxes, parent row `N Subtasks` badge) | `POST /api/tasks` (`parentTaskId`) + `PATCH` |
| Optimistic Concurrency (`409`) | `expectedVersion` handling | Preserved in `TaskDetailPanel` & `TaskRow` with `409` conflict banner & refresh/overwrite prompt | `expectedVersion` on `PATCH /api/tasks/[taskId]` |
| Search, Filter & Sort | `TaskFiltersBar` + `⌘K` | Sidebar `Search` input + workspace `Filter` / `Sort` toolbar + `⌘K` Command Bar | `GET /api/tasks?search=&priority=&status=&sortBy=&sortOrder=` |
| Lists & Tags | `projectId` (nullable) | Sidebar `LISTS` (`Personal`, `Work`, `Ideas`, `+ Add New List` w/ 8 swatches) mapped to `task.projectId`; `TAGS` (`+ Add Tag`, filter & assign) | `Task.projectId` + owner-scoped `ListStore` & `TagStore` |

---

## 3. Operating Modes, AI Assistant & 8 Specialist Agents

| Capability | Existing Implementation | V2 Preservation Mapping | Backend / Stream Preserved |
|---|---|---|---|
| **Traditional Mode** | `WorkspaceModeProvider` (`traditional`) | Top-bar segmented `ModeToggle` (`Traditional` active); full manual CRUD + optional `Ask Karya` floating pill | REST `/api/tasks*` |
| **Split Mode** | `WorkspaceModeProvider` (`split`) | Main workspace on left + contextual `ConversationWorkspace` panel on right (`xl:grid-cols-[1fr_380px]`) | REST `/api/tasks*` + `POST /api/chat` + SWR cross-mode revalidation |
| **Agentic Mode** | `WorkspaceModeProvider` (`agentic`) | Full-canvas minimalist `ConversationWorkspace` with conversation history sidebar/selector | `POST /api/chat` + `/api/conversations*` |
| **3-Layer Streaming UI** | `stream-client.ts` | Preserved `parseJsonEventStream` / `readUIMessageStream` driving `AgentActivityChip`, `ToolExecutionCard`, and `ConfirmationCard` | `POST /api/chat` (`ai@7.1.5`) |
| **8 Specialist Agents** | `agent-registry.ts` (`task`, `planning`, `priority`, `reminder`, `productivity`, `habit`, `research`, `memory`) | All 8 agents surfaced via `AgentActivityChip` & prompt suggestions; zero generic chatbot replacement | `MainOrchestrator` + `SpecialistRunner` (untouched) |
| **Confirmation Workflows** | `ConfirmationCard` | V2 minimalist `ConfirmationCard` (`Confirm` / `Cancel`) for `TASK_DELETE` / `TASK_PURGE` | `POST /api/confirmations/[id]/confirm` & `/cancel` |

---

## 4. Voice Experience (`CF-08` & `OD-010` Gemini TTS)

| Capability | Existing Implementation | V2 Preservation Mapping |
|---|---|---|
| Voice Input & STT | `VoiceInputBar` + `src/lib/frontend/voice/adapters.ts` | Minimalist mic button integrated into `Ask Karya` / `ConversationWorkspace` input bar |
| Editable Transcripts | `VoiceInputBar` draft editor | Preserved editable transcript preview before sending to `/api/chat` or task quick-add |
| Multilingual + Code-Switching | `language-detector.ts` (`en`, `hi`, `mr`, Hinglish, Minglish) | Preserved `auto` + explicit `en` / `hi` / `mr` selector in `VoicePreferencesPopover` & `/settings` |
| TTS Playback | `VoicePlaybackControls` + `/api/voice/tts` (`gemini-3.1-flash-tts-preview`) + Web Speech fallback | Preserved playback controls on assistant replies (with fixed `resolveLocalDevSyntheticHeaders` on `/api/voice/tts`) |
| Permissions & Fallbacks | Unsupported browser / denied mic alerts | Preserved accessible error/fallback banners in V2 styling |

---

## 5. Security, Ownership & Governance Boundaries

| Boundary | Preservation Status |
|---|---|
| `FailClosedIdentityResolver` (`OD-006`) | **100% Preserved.** Server validation `^[A-Za-z0-9._:-]{1,128}$` untouched. Local dev header fix only in client helper + dev diagnostics. |
| RLS & Tenant Isolation (`app_runtime`) | **100% Preserved.** Zero DB/API changes. |
| ESLint Import Boundaries | **100% Preserved.** `src/components/**` & `src/app/(workspace)/**` only call `src/lib/frontend/**`. |
| Performance Budget (`OD-027`) | **Improved.** Removing Three.js (`three`), `lenis`, and eager `gsap` keeps app+vendor `<= 110 KB` gzip and total initial route `<= 280 KB` gzip. |
