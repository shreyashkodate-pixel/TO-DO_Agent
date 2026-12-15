# Testing Strategy
## TO-DO — Quality Engineering, Test Layers, Safety, and Release Gates

**Version:** 1.0  
**Status:** Required baseline; numeric release thresholds to be finalized  
**Audience:** Antigravity, engineering, QA, Product Owner

---

## 1. Purpose

This document defines how TO-DO will be tested across backend, database, agentic behavior, frontend, security, and end-to-end integration. Tests must provide evidence that approved requirements work and that safety boundaries are enforced by code.

## 2. Testing principles

1. Test behavior and requirements, not implementation trivia.
2. Default automated tests must not call a live paid LLM.
3. Use deterministic mocks/fakes for model and external services.
4. Test real PostgreSQL behavior in the database phase; SQLite-only tests are not sufficient evidence for PostgreSQL-specific behavior.
5. Verify ownership and authorization at service, repository, API, and tool boundaries as appropriate.
6. Test failures, retries, cancellation, and partial completion.
7. Destructive-action safety must be verified independently of prompt wording.
8. Every bug fix should add a regression test.
9. Tests must be repeatable and isolated.
10. Do not log or expose secrets during tests.

## 3. Test levels

### 3.1 Static checks
- TypeScript strict typecheck.
- ESLint.
- Prettier check.
- Import-boundary enforcement.
- Dependency/security checks as approved.
- Build check.

### 3.2 Unit tests
Target:
- Domain/application services.
- Zod schemas.
- Permission manager.
- Tool result helpers.
- Date/time and timezone helpers.
- Orchestrator routing and limit logic.
- Pure UI helpers in frontend phase.

Use mocked repositories and external services.

### 3.3 API contract tests
Verify:
- Request validation.
- Response envelope.
- Status codes.
- Error mapping.
- Identity injection.
- Owner scoping.
- Pagination/filter allowlists.
- Idempotency and concurrency behavior where implemented.

### 3.4 Database integration tests
Use an isolated PostgreSQL test database.
Verify:
- Drizzle queries and transactions.
- Foreign keys and constraints.
- Owner scoping.
- Migration application.
- Unique constraints.
- Soft delete/cascade behavior.
- Optimistic concurrency if implemented.
- Query ordering and indexes for critical paths.

### 3.5 Agent and tool tests
Use mocked model responses and real tool execution against mocked services or test database.
Verify:
- Correct tool selection for representative intents.
- Zod rejects malformed arguments.
- No tool schema contains `userId`.
- Tools cannot import repositories/database.
- Tool invokes exactly the intended service.
- Tool result envelope is accurate.
- Failed tools are not described as successful.
- Step/delegation limits work.
- Sequential tool execution.
- Parallel independent read operations.
- Conflicting writes are serialized/rejected.
- Cancellation and timeout behavior.

### 3.6 Multi-agent orchestration tests
Verify:
- Intent routes to the expected agent.
- Least-privilege permissions are applied.
- Agent handoff payloads are validated.
- Delegation cycles/depth are bounded.
- Partial failure is reported honestly.
- Parallel work does not cause conflicting mutations.
- Orchestrator never bypasses tools/services.
- Memory and conversation context remain owner-scoped.

### 3.7 Streaming tests
Verify:
- First response event is emitted promptly within agreed target.
- Text chunks render progressively.
- Agent events are ordered and correlated.
- Tool events show started/completed/failed.
- Stop/cancel works.
- Partial output is retained where supported.
- Reconnect does not duplicate persisted messages.
- Stream errors are safe and understandable.
- Animation does not block or delay streamed content.

### 3.8 Frontend component and interaction tests
In Phase 3:
- Task create/edit/complete/delete flows.
- Loading, empty, error, success, disabled states.
- Tool call cards and confirmation card.
- Agent activity panel.
- Chat stop/retry.
- Navigation and view switching.
- Search/filter.
- Responsive layouts.
- Keyboard and focus behavior.
- Reduced-motion behavior.
- Sound/haptic preference controls.

### 3.9 End-to-end tests
Run representative flows across browser, API, agent, and PostgreSQL:
- Create task in Traditional Mode; find it through Agentic Mode.
- Create task through Agentic Mode; see it in Traditional Mode.
- Update and complete task through both modes.
- Request deletion; verify no deletion before user confirmation; confirm and verify exactly one deletion.
- Two owners cannot read each other's tasks or conversations.
- Conversation follow-up uses correct context.
- Provider failure does not corrupt task state.
- Mobile and desktop core flows work.

### 3.10 Security tests
- Prompt injection in task title/description.
- Prompt injection in research content/tool output.
- Cross-owner resource ID attempts.
- Cross-conversation ID attempts.
- Tool permission escalation.
- Direct confirmation endpoint replay.
- Expired confirmation.
- Tampered pending action.
- XSS payload rendering.
- SQL injection input.
- Oversized input and payload.
- Rate limiting when implemented.
- Secret leakage scans and log review.

### 3.11 Live model tests and evaluations
Separate opt-in suite only:
- Real provider smoke tests.
- Cost-aware test prompts.
- Agent eval dataset with expected tool selection and final state.
- Measure correctness, safe refusal/clarification, honesty, and completion.
- Do not make nondeterministic live model calls part of the default CI suite.

The number of eval cases and minimum pass rate must be agreed before the relevant release gate. A prior draft idea of 30–50 cases and 90% pass rate is a candidate, not yet an approved threshold.

## 4. Test data and environments

- Unit tests: no external network.
- API tests: isolated app/test dependencies.
- Database integration: isolated Supabase test database or controlled PostgreSQL test environment.
- Live tests: explicitly invoked and separated from CI default.
- Never run destructive tests against staging or production.
- Use synthetic test data; do not copy personal production data into test environments.
- Local development, staging/preview, and production databases must be separate.

## 5. Test organization (suggested)

```text
tests/
  unit/
    services/
    validation/
    permissions/
    orchestration/
    helpers/
  api/
  integration/
    repositories/
    postgres/
  agent/
    tools/
    orchestration/
  streaming/
  security/
  evals/
  e2e/
```

Frontend tests may live alongside components or under a dedicated `web` test tree, as finalized in TDD.

## 6. Requirement traceability

Every requirement ID in SRS must map to:
- One or more test cases.
- Relevant implementation component.
- Phase acceptance criterion.
- Evidence (test output, CI run, or manual test report).

Maintain a requirements traceability matrix as the project grows.

## 7. Phase-specific quality gates

### Phase 0 — Planning/foundation
- Requirements and architecture reviewed.
- Tool contracts and API contracts reviewed.
- Database design approved before DB implementation.
- Test strategy and phase acceptance criteria approved.
- Repository conventions and CI approach agreed.

### Phase 1 — Backend
- Unit and API contract tests pass.
- Service and agent/tool tests pass using mocked repositories/models as appropriate.
- Static checks pass.
- Ownership, permissions, validation, confirmation logic, and stream behavior tested.
- No direct agent/database access.
- No frontend implementation.

### Phase 2 — Database
- Migrations apply to isolated PostgreSQL environments.
- Repository integration tests pass.
- Constraints, ownership, transactions, and idempotency tests pass.
- No schema drift.
- No frontend implementation.

### Phase 3 — Frontend
- Component and E2E tests pass.
- Traditional and Agentic flows integrate with approved backend/database contracts.
- Responsive, accessibility, reduced-motion, and visual QA pass.
- Streaming UI remains responsive.
- No business logic duplicated in client.

### Phase 4 — System integration/release validation
- Full end-to-end suite passes.
- Security review and threat tests pass.
- Performance and cost budgets meet approved thresholds.
- Known defects and residual risks are documented.
- Product Owner accepts release candidate.

### Later authentication/deployment phase
- Real session tests.
- Two or more real-user isolation tests.
- Rate limiting and origin/CSRF controls.
- Production secret management.
- Backup/restore rehearsal.
- Deployment and rollback validation.

## 8. Defect severity

Suggested classification:
- **Critical:** data exposure, unauthorized destructive action, secret leakage, unrecoverable data corruption.
- **High:** core task/agent workflow broken, owner isolation failure, confirmation bypass.
- **Medium:** important feature degraded with workaround.
- **Low:** cosmetic or minor usability issue.

Critical and High defects block phase sign-off unless Product Owner explicitly approves a documented exception.

## 9. Test reporting

Every phase report should include:
- Scope tested.
- Test commands and environment (without secrets).
- Passed/failed/skipped counts.
- Relevant CI evidence.
- Defects and severity.
- Coverage summary.
- Known limitations.
- Acceptance criteria status.
- Recommendation: PASS / PASS WITH CONDITIONS / FAIL.
- Product Owner decision.

## 10. Open testing decisions

- Numeric API/stream latency targets.
- Code coverage target.
- Agent eval pass threshold and dataset size.
- Supported browser/device matrix.
- Accessibility conformance target.
- Load/concurrency profile.
- Security scanning tools and cadence.
