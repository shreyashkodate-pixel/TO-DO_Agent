# Document Pack Index

| File | Role | Status |
|---|---|---|
| PRD.md | Product vision, approved scope, UX and technology direction | Approved product baseline |
| SRS.md | Functional/non-functional requirements and acceptance evidence | Consolidated requirements baseline |
| MULTI_AGENT_ARCHITECTURE.md | Orchestrator and specialist agent design | Approved direction; detailed protocols open |
| AGENT_TOOL_CATALOGUE.md | Core and extended tools, permissions, execution rules | Initial seven established; extended schemas open |
| API_SPECIFICATION.md | Backend endpoint and streaming contracts | Contract baseline; exact payloads open |
| DATABASE_DESIGN.md | Conceptual schema, ownership, migrations and operations | Design baseline; physical schema open |
| TESTING_STRATEGY.md | Test layers, safety tests and phase gates | Required testing baseline |
| IMPLEMENTATION_ROADMAP.md | Phase boundaries, dependencies and sign-off process | Proposed gated sequence |

## Important open decisions
- LLM provider and model.
- Exact agent routing, inter-agent handoff, concurrency, retry and resume rules.
- Exact Zod schemas and permission grants for all tools.
- Physical database schema, RLS, retention and backup targets.
- Durable scheduler/background job mechanism.
- Authentication provider and session model for later phase.
- Detailed UI references, design tokens and final screen flows.
- Numeric performance, cost and AI evaluation thresholds.
