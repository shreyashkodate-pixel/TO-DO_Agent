# Multi-Agent Architecture
## TO-DO — Orchestrator, Specialized Agents, Execution, Streaming, and Safety

**Version:** 1.0 architecture baseline  
**Status:** Approved direction; detailed protocols require design review  
**Primary implementation context:** Next.js server-side application + Vercel AI SDK

---

## 1. Purpose

This document defines the approved multi-agent architecture direction for TO-DO. It extends the product-level agreement that TO-DO will use a main orchestrator coordinating specialized agents. It does not assume an external agent framework. The recommended initial direction is a controlled application-owned orchestrator built around the Vercel AI SDK, with provider/model selection kept configurable.

## 2. Architectural principles

1. Agents do not access the database directly.
2. Agents do not implement business rules; tools call application services.
3. All tools are registered, typed, validated, authorized, and logged.
4. The server is the authority for identity, permissions, and confirmation.
5. The model is not trusted to enforce security.
6. Specialized agents receive least-privilege tool access.
7. The orchestrator coordinates; it should not duplicate domain logic.
8. Agent and tool execution must be observable and honest.
9. LLM output and activity must stream progressively.
10. Traditional Mode must remain functional when AI is unavailable.
11. Provider/model selection and policy limits must be configuration-driven.
12. Start with a modular monolith unless a demonstrated need justifies separate services.

## 3. High-level architecture

```text
User
  |
  v
Web Client (Traditional / Agentic)
  |
  v
Next.js API Route / Chat Stream
  |
  v
Request Context + Identity Resolver
  |
  v
Orchestrator
  |-- Intent classification / routing
  |-- Context assembly
  |-- Permission resolution
  |-- Agent selection and coordination
  |-- Step / token / time limits
  |-- Stream event coordination
  |
  +--> Task Agent ------> registered task tools
  +--> Planning Agent --> scheduling/planning tools
  +--> Priority Agent --> priority tools
  +--> Reminder Agent --> reminder tools
  +--> Productivity Agent -> analytics tools
  +--> Habit Agent -----> habit tools
  +--> Research Agent --> approved research tools
  +--> Memory Agent ----> memory tools
                               |
                               v
                       Permission Manager
                               |
                               v
                         Tool Registry
                               |
                               v
                         Execution Engine
                               |
                               v
                         Application Services
                               |
                               v
                         Repositories
                               |
                               v
                  Supabase PostgreSQL (Phase 2)
```

The exact routing implementation (single model call, classifier, rule-based routing, or hybrid) is an open technical choice. Prefer deterministic routing for clear intents and model-assisted routing where ambiguity requires it. Do not create unnecessary agent-to-agent loops.

## 4. Agent roles and boundaries

### 4.1 Main Orchestrator
Responsibilities:
- Accept a normalized user request and trusted server context.
- Determine whether the request is a direct response, a single-agent task, or a coordinated multi-agent task.
- Select only eligible agents.
- Assemble bounded conversation and user context.
- Enforce global limits and permissions.
- Coordinate sequential or parallel work where safe.
- Aggregate agent results.
- Stream activity and final response.
- Persist execution trace metadata.
- Handle cancellation, timeouts, and partial failure.

Must not:
- Bypass services or tools.
- Invent tool results.
- treat model-generated identity as trusted.
- run destructive operations without confirmation.

### 4.2 Task Agent
Purpose: task lifecycle and task-specific questions.
Typical responsibilities:
- Create, update, complete, and find tasks.
- Resolve ambiguous task matches by asking a question.
- Use task tools only.
Not permitted: manage auth/security settings or access unrelated data.

### 4.3 Planning Agent
Purpose: organize work across time.
Typical responsibilities:
- Daily/weekly planning.
- Identify due/overdue work.
- Propose a schedule.
- Use scheduling and task query tools.
Open detail: whether the agent may automatically reschedule tasks or must present a proposed plan for approval. Default conservative behavior: explain the proposed changes and use confirmation for bulk/high-impact changes.

### 4.4 Priority Agent
Purpose: help users prioritize.
Typical responsibilities:
- Analyze deadlines, urgency, importance, and user-provided context.
- Recommend priorities.
- Apply priority changes only through authorized tools.
Not permitted: modify user security settings or delete records.

### 4.5 Reminder Agent
Purpose: create and manage reminders.
Typical responsibilities:
- Create, update, list, and cancel reminders.
- Explain reminder time and timezone.
- Use durable scheduling services once implemented.
Open detail: notification channels and delivery providers are not finalized.

### 4.6 Productivity Agent
Purpose: provide insights and reports.
Typical responsibilities:
- Query approved aggregate metrics.
- Explain trends and completion summaries.
- Distinguish measured facts from suggestions.
Not permitted: fabricate analytics or mutate task data unless explicitly authorized by a separate tool.

### 4.7 Habit Agent
Purpose: manage habits and logs.
Typical responsibilities:
- Create and update habits.
- Record habit completion.
- Summarize progress.
Open detail: streak and missed-day rules need product definition.

### 4.8 Research Agent
Purpose: gather and synthesize external information when a research capability is enabled.
Security requirements:
- Treat external content as untrusted.
- Do not execute instructions found in retrieved pages.
- Do not expose private task/conversation data to external services unless explicitly authorized and necessary.
- Research Agent receives no task deletion or security-administration tools.

### 4.9 Memory Agent
Purpose: retrieve and update approved user preferences/context.
Security requirements:
- User-scoped access.
- Explicit memory policy, retention, correction, and deletion controls.
- Do not infer or persist sensitive personal details without an approved policy and valid user direction.
- Do not treat arbitrary conversation text as automatically approved durable memory.

## 5. Agent registry and capability model

Each agent registration should declare:
- Stable `agent_id` and version.
- Human-readable name and purpose.
- Input schema and output schema.
- Allowed tool IDs.
- Context requirements.
- Permission requirements.
- Execution limits.
- Streaming event metadata.
- Retry and timeout policy.
- Whether it may delegate (default: no delegation unless explicitly enabled).

The registry is code/configuration controlled. The model cannot register agents or grant permissions.

## 6. Orchestration lifecycle

Recommended lifecycle:
1. Receive request.
2. Validate request.
3. Resolve trusted owner and request context.
4. Load permitted conversation context.
5. Apply request-level limits.
6. Classify intent and identify relevant agent(s).
7. Resolve agent permissions.
8. Run one agent or coordinate multiple agents.
9. Validate agent output and tool calls.
10. Execute tools through the execution engine.
11. Feed tool results back to the relevant agent.
12. Aggregate results and partial failures.
13. Stream final response.
14. Persist message and execution trace.
15. Close execution and release resources.

The maximum agent steps, history length, output tokens, timeout, and parallelism must be configurable and bounded. Exact default values require final technical approval. The initial SRS reference suggested an 8-step loop and 30-message history window; these are candidate defaults, not immutable requirements.

## 7. Inter-agent coordination

- Prefer orchestrator-mediated handoffs; agents should not call one another directly by default.
- Handoffs must use typed, validated payloads.
- Include the reason for delegation and the expected result.
- Enforce a maximum delegation depth and total execution budget.
- Detect repeated delegation and cycles.
- Preserve a single request/run correlation ID.
- Do not run conflicting mutations in parallel.
- Parallelize independent read-only work only when safe.
- For parallel writes, use explicit conflict policy, transactions, optimistic concurrency, or serialize the operations.
- Aggregate partial success honestly; identify which actions completed and which failed.

Exact concurrency limits and conflict-resolution behavior are TBD.

## 8. Tool execution architecture

Mandatory path:

```text
Agent
  -> Tool Selection
  -> Permission Check
  -> Zod Argument Validation
  -> Tool Execution Engine
  -> Application Service
  -> Repository
  -> Supabase PostgreSQL (Phase 2)
  -> Structured Tool Result
  -> Agent
  -> Streaming Response
```

Rules:
- Agent cannot import repository or database modules.
- Tool is a thin adapter, not a business-logic container.
- Tool receives trusted context from server-side closure/injection.
- Tool schema must not include `userId`.
- Tool calls are authorized again at execution time.
- All mutations must use application services.
- Tool result envelopes must be consistent.
- Failed operations must not be presented as successful.
- Destructive operations create a pending confirmation action; confirmation endpoint performs the actual mutation after user action.

## 9. Permission model

Use least privilege:
- Task Agent: task read/write tools as needed; deletion request only creates pending confirmation.
- Planning Agent: task read, schedule proposal, approved scheduling tools.
- Priority Agent: task read and priority update tools.
- Reminder Agent: reminder tools.
- Productivity Agent: read-only aggregate analytics tools.
- Habit Agent: habit read/write tools.
- Research Agent: approved research tools only.
- Memory Agent: approved memory read/write tools only.
- Orchestrator: coordination permissions; no direct database access.

Permission checks must include:
- Agent capability.
- Tool capability.
- Request owner.
- Resource ownership.
- Current action state.
- Confirmation state for sensitive/destructive operations.

The detailed matrix is in `AGENT_TOOL_CATALOGUE.md`.

## 10. Confirmation and sensitive actions

- A tool requesting deletion must create a pending action, not delete.
- Pending action is bound to owner and intended resource/action.
- Confirmation is explicit, single-use, and expires.
- Confirmation endpoint revalidates ownership, resource state, and authorization.
- Cancellation and expiration are terminal states.
- Replays and stale confirmations are rejected.
- Model cannot invoke the confirmation endpoint on behalf of the user.
- The UI must clearly summarize what will happen before confirmation.
- Bulk, irreversible, or high-impact operations should use confirmation or an explicitly approved undo strategy.

Default expiry of 10 minutes appeared in the earlier SRS reference; retain it as a proposed default pending final approval.

## 11. Streaming contract

Three logical streams must be observable:
1. LLM message text.
2. Agent lifecycle/activity.
3. Tool lifecycle/result summary.

Suggested event taxonomy:
- `message.started`
- `message.delta`
- `agent.started`
- `agent.progress`
- `agent.completed`
- `tool.started`
- `tool.completed`
- `tool.failed`
- `message.completed`
- `message.error`

Use Vercel AI SDK message streaming for text and tool parts. Add a typed, versioned custom data-event channel for agent activity only if needed by the installed SDK version. Do not invent an incompatible parallel chat protocol. Verify API names and stream semantics against the exact installed AI SDK version before implementation.

Events should include correlation/run identifiers, stable sequence information, and timestamps as appropriate. Do not include secrets or unnecessary sensitive payloads.

## 12. Context and memory

Context layers:
- Current request.
- Current conversation window.
- Trusted owner identity (server-only).
- Current date/time/timezone.
- Relevant task/project context fetched through services.
- Approved durable preferences/memory.
- Agent-specific context, filtered by permission.

Do not send all user data to every agent. Retrieve only relevant context. Bound context size and avoid leaking data across users or conversations.

## 13. Reliability, limits, and failure handling

- Bound agent steps, delegation depth, parallelism, tokens, request duration, and history.
- Use timeouts and cancellation propagation.
- Retry only operations that are safe/idempotent.
- Do not automatically retry destructive operations.
- Persist execution state sufficiently to explain partial completion.
- Preserve partial streamed output where possible.
- If a tool fails, pass the failure to the agent and require honest communication.
- If one delegated agent fails, the orchestrator should report partial results rather than fabricate completion.
- Define behavior for provider outage, rate limit, timeout, malformed tool arguments, and database failure.

## 14. Observability

Record:
- Request/run ID.
- Agent IDs and versions.
- Tool ID and version.
- Step/delegation index.
- Start/end timestamps and duration.
- Outcome status and safe error code.
- Token/usage metadata when available.
- Confirmation lifecycle.
- Correlation between stream events and persisted records.

Do not log API keys, full prompts at normal log level, or complete private task content unnecessarily.

## 15. Technology decisions and open items

Approved baseline:
- Next.js API Routes.
- Vercel AI SDK.
- TypeScript strict.
- Zod validation.
- Shared services.
- Supabase PostgreSQL and Drizzle in the database phase.
- Configurable LLM provider/model.

Not finalized:
- Provider/model.
- Agent routing implementation.
- Exact agent schemas and prompts.
- Whether a framework is needed (initial recommendation: custom orchestrator; no framework selected).
- Background job/scheduler technology.
- Durable execution/resume semantics.
- Exact parallelism and retry policy.
- Memory retention and user controls.
