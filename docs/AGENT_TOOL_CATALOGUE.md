# Agent Tool Catalogue
## TO-DO — Tool IDs, Schemas, Permissions, Safety, and Execution Contracts

**Version:** 1.0 catalogue baseline  
**Status:** Initial seven approved as foundation; extended tools approved as product direction  
**Audience:** Antigravity, backend developers, QA, Product Owner

---

## 1. Purpose

This catalogue defines the tool surface available to the orchestrator and specialized agents. Tools are the only supported bridge between an agent and application business capabilities. Agents must never access repositories or the database directly.

## 2. Mandatory execution contract

```text
Agent
  -> Tool Selection
  -> Permission Check
  -> Zod Validation
  -> Tool Execution
  -> Application Service
  -> Repository
  -> Supabase PostgreSQL
  -> Tool Result
  -> Agent
  -> Streaming Response
```

Rules:
1. Every tool is registered with a stable ID, version, description, input schema, permission, owner scope, and service mapping.
2. All arguments are validated with Zod on the server.
3. `userId` is injected from trusted server context and never appears in model-facing schemas.
4. Tools are thin wrappers; business rules live in services.
5. Tools never import repositories or database modules.
6. Mutations return the actual service outcome.
7. Errors use a stable structured envelope.
8. Destructive actions require explicit confirmation.
9. Every execution is traceable.
10. Agents receive only least-privilege tools.

## 3. Standard result envelopes

Success:
```ts
type ToolSuccess<T> = {
  ok: true;
  data: T;
  meta?: { requestId?: string; durationMs?: number };
};
```

Failure:
```ts
type ToolFailure = {
  ok: false;
  error: {
    code: string;
    message: string;
    retryable?: boolean;
  };
};
```

Do not return stack traces, secrets, or internal SQL/provider details to the model or client. The model must not claim success when `ok` is false.

## 4. Initial seven task tools

These seven tools are the stable foundation inherited from the original requirements baseline.

### 4.1 `createTask`
- **Agent access:** Task Agent; Orchestrator may route to Task Agent.
- **Purpose:** Create one task.
- **Candidate input:** `title` (required), `description?`, `priority?`, `dueAt?`, `projectId?`, `categoryId?`, `tagIds?`.
- **Service:** `TaskService.create`.
- **Output:** created task summary and ID.
- **Validation:** title required and bounded; description bounded; enum/date/ID validation.
- **Side effects:** creates task.
- **Confirmation:** not normally required.
- **Open:** exact field names and default priority to be frozen in SRS/API/database design.

### 4.2 `getAllTasks`
- **Agent access:** Task, Planning, Priority, Reminder, Productivity (read scope as needed).
- **Purpose:** List tasks for the trusted owner, with optional filters/search.
- **Candidate input:** `search?`, `status?`, `priority?`, `dueBefore?`, `dueAfter?`, `projectId?`, `limit?`, `cursor?`.
- **Service:** `TaskService.list`.
- **Output:** paginated task summaries.
- **Side effects:** none.
- **Confirmation:** no.

### 4.3 `getTaskById`
- **Agent access:** Task Agent and other agents only when needed.
- **Purpose:** Retrieve one task by ID with ownership verification.
- **Input:** `id`.
- **Service:** `TaskService.getById`.
- **Output:** task detail.
- **Side effects:** none.
- **Confirmation:** no.

### 4.4 `updateTask`
- **Agent access:** Task Agent; Planning/Priority only through scoped capability where authorized.
- **Purpose:** Update allowed task fields.
- **Candidate input:** `id`, one or more permitted fields.
- **Service:** `TaskService.update`.
- **Output:** updated task summary.
- **Validation:** field allowlist, field constraints, ownership.
- **Confirmation:** ordinary single-task edits may not require confirmation; bulk/high-impact updates require a policy decision/confirmation.

### 4.5 `deleteTask`
- **Agent access:** Task Agent can request; no agent can directly execute deletion.
- **Purpose:** Initiate a deletion request.
- **Input:** `id`.
- **Service:** task lookup + `ConfirmationService.createPendingAction`.
- **Output:** `{ status: "confirmation_required", confirmationId, summary, expiresAt }`.
- **Side effect:** creates pending action only.
- **Critical rule:** MUST NOT delete the task.
- **Actual deletion:** user clicks Confirm; confirmation API rechecks ownership, expiry, pending status, and task state before calling `TaskService.delete`.
- **Replay:** single-use; reject stale or already-resolved confirmation.

### 4.6 `completeTask`
- **Agent access:** Task Agent; Planning Agent where explicitly allowed.
- **Purpose:** Mark a task complete.
- **Input:** `id`.
- **Service:** `TaskService.complete`.
- **Output:** updated task state.
- **Confirmation:** not normally required for a single task; bulk completion policy must be finalized.

### 4.7 `getPendingTasks`
- **Agent access:** Task, Planning, Reminder, Productivity.
- **Purpose:** List incomplete tasks for the trusted owner.
- **Input:** optional filters/limit.
- **Service:** `TaskService.getPending`.
- **Output:** task summaries.
- **Side effects:** none.

## 5. Extended approved tool catalogue

The following tools are approved as future capability direction. Their precise schemas and phase assignments must be finalized before implementation.

### 5.1 Projects
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `createProject` | Create project | Task Agent | project:create |
| `updateProject` | Update project | Task Agent | project:update |
| `getProjects` | List/get projects | Task, Planning, Productivity | project:read |
| `archiveProject` | Archive project | Task Agent | project:archive; confirmation policy TBD |

### 5.2 Categories
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `createCategory` | Create category | Task Agent | category:create |
| `updateCategory` | Update category | Task Agent | category:update |
| `getCategories` | List categories | Task Agent | category:read |

### 5.3 Subtasks
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `createSubtask` | Create subtask | Task Agent | subtask:create |
| `updateSubtask` | Update subtask | Task Agent | subtask:update |
| `completeSubtask` | Complete subtask | Task Agent | subtask:complete |

### 5.4 Checklists
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `createChecklist` | Create checklist | Task Agent | checklist:create |
| `updateChecklistItem` | Update/check item | Task Agent | checklist:update |

### 5.5 Scheduling
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `scheduleTask` | Schedule task | Planning Agent | schedule:create |
| `rescheduleTask` | Change scheduled time | Planning Agent | schedule:update |
| `getSchedule` | Read schedule | Planning, Reminder | schedule:read |

### 5.6 Reminders
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `createReminder` | Create reminder | Reminder Agent | reminder:create |
| `updateReminder` | Update reminder | Reminder Agent | reminder:update |
| `getReminders` | List reminders | Reminder Agent | reminder:read |

### 5.7 Habits
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `createHabit` | Create habit | Habit Agent | habit:create |
| `logHabit` | Record habit activity | Habit Agent | habit:log |
| `getHabits` | Read habits and progress | Habit Agent | habit:read |

### 5.8 Goals
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `createGoal` | Create goal | Habit/Planning Agent (final owner TBD) | goal:create |
| `updateGoal` | Update goal | Habit/Planning Agent (final owner TBD) | goal:update |
| `getGoalProgress` | Read progress | Habit, Productivity | goal:read |

### 5.9 Search
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `searchTasks` | Search tasks | Task, Planning, Priority | task:read |
| `searchProjects` | Search projects | Task, Planning | project:read |

### 5.10 Analytics
| Tool | Purpose | Candidate agent | Permission |
|---|---|---|---|
| `getProductivityStats` | Read aggregate productivity metrics | Productivity Agent | analytics:read |
| `getTaskCompletionReport` | Read completion report | Productivity Agent | analytics:read |

## 6. Agent permission matrix

Legend: R = read, W = write through approved tools, P = propose/coordinate, — = no access. Exact permissions must be implemented as explicit capability grants, not inferred from agent prompts.

| Capability | Task | Planning | Priority | Reminder | Productivity | Habit | Research | Memory |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Task read | R | R | R | R | Aggregate R | — | — | — |
| Task create/update | W | Scoped W TBD | Priority-only W | — | — | — | — | — |
| Task delete | Request confirmation only | — | — | — | — | — | — | — |
| Project/category | W/R | R | R as needed | — | Aggregate R | — | — | — |
| Scheduling | — | W/R | — | R | — | — | — | — |
| Reminders | — | R as needed | — | W/R | — | — | — | — |
| Habits | — | R as needed | — | — | Aggregate R TBD | W/R | — | — |
| Goals | — | W/R TBD | — | — | Aggregate R | W/R TBD | — | — |
| Analytics | — | — | — | — | R | — | — | — |
| External research | — | — | — | — | — | — | R/Research | — |
| User memory | Context only | Context only | Context only | Context only | Context only | Context only | — | Scoped W/R |

The orchestrator is responsible for coordination but does not receive unrestricted direct data access.

## 7. Confirmation classes

At minimum:
- Delete task: always confirmation-required.
- Archive project: confirmation policy to finalize.
- Bulk changes: confirmation or explicit preview/approval.
- Irreversible operations: confirmation-required.
- Routine reversible single-item edits: may proceed under tool permission.

A confirmation record must bind:
- Owner ID.
- Action type.
- Resource IDs.
- Validated action payload or payload hash.
- Creation and expiry timestamps.
- Status.
- Single-use resolution metadata.

Never trust a model-generated confirmation ID without checking ownership and state.

## 8. Tool registration metadata

Recommended registration shape (illustrative, not final code):
```ts
type ToolDefinition<Input, Output> = {
  id: string;
  version: number;
  description: string;
  inputSchema: ZodType<Input>;
  requiredPermissions: string[];
  allowedAgents: string[];
  execute: (input: Input, context: TrustedToolContext) => Promise<ToolResult<Output>>;
};
```

Trusted context may contain owner ID, conversation ID, request ID, timezone, and permission grants. It must be created server-side.

## 9. Validation and date handling

- Validate all IDs, enum values, strings, arrays, and date/time inputs.
- Set reasonable maximum lengths and list limits.
- Use ISO 8601 for transport unless a specific API contract says otherwise.
- Interpret natural-language dates with current date/time and timezone in context.
- Clarify ambiguous dates, task matches, or multiple possible targets.
- Never guess which duplicate task the user meant when ambiguity materially affects a mutation.

## 10. Logging and trace

Each tool execution should record:
- Tool ID/version.
- Agent ID/version.
- Request/run ID.
- Step index.
- Start/end time and duration.
- Safe argument summary.
- Result status and safe summary.
- Error code if failed.
- Token/usage metadata where available.

Avoid storing full sensitive prompts or task content unless explicitly justified and governed by retention policy.

## 11. Open decisions

- Exact Zod schemas for all tools.
- Default values and field naming.
- Bulk action confirmation policy.
- Project archive/delete semantics.
- Goal ownership between Habit and Planning agents.
- Reminder delivery channels.
- Scheduler implementation and idempotency.
- Exact memory tools and approval UX.
- Research provider and data-sharing constraints.
- Tool version compatibility strategy.
