import type {
  AgentRun,
  AgentRunStatus,
  ToolExecutionStatus,
  ToolExecutionTrace,
  UsageSummary,
} from "../agent-run";
import type { AgentRunId, ConversationId, OwnerId } from "../ids";

export interface StartAgentRunPortInput {
  readonly ownerId: OwnerId;
  readonly conversationId: ConversationId;
  readonly requestId: string;
}

export interface RecordToolStepPortInput {
  readonly ownerId: OwnerId;
  readonly runId: AgentRunId;
  readonly agentId: string;
  readonly agentVersion: string;
  readonly toolId: string;
  readonly toolVersion: string;
  readonly stepIndex: number;
  readonly status: ToolExecutionStatus;
  readonly redactedArgsSummary: Record<string, unknown>;
  readonly resultSummary?: Record<string, unknown> | null;
  readonly errorCode?: string | null;
  readonly durationMs?: number | null;
}

export interface FinishAgentRunPortInput {
  readonly ownerId: OwnerId;
  readonly runId: AgentRunId;
  readonly status: Exclude<AgentRunStatus, "RUNNING">;
  readonly stepCount: number;
  readonly errorCode?: string | null;
  readonly usageSummary?: UsageSummary | null;
}

/**
 * Pure domain execution-trace persistence port used by the orchestrator without importing services/repositories.
 */
export interface ExecutionTracePort {
  startRun(input: StartAgentRunPortInput): Promise<AgentRun>;
  recordToolStep(input: RecordToolStepPortInput): Promise<ToolExecutionTrace>;
  finishRun(input: FinishAgentRunPortInput): Promise<AgentRun>;
}
