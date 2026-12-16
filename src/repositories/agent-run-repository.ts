import type {
  AgentRun,
  AgentRunStatus,
  ToolExecutionStatus,
  ToolExecutionTrace,
  UsageSummary,
} from "@/domain/agent-run";
import type { AgentRunId, ConversationId, OwnerId } from "@/domain/ids";

export interface CreateAgentRunInput {
  readonly conversationId: ConversationId;
  readonly requestId: string;
  readonly nowIso?: string;
}

export interface UpdateAgentRunInput {
  readonly status: AgentRunStatus;
  readonly stepCount?: number;
  readonly maxSteps?: number;
  readonly completedAt?: string | null;
  readonly errorCode?: string | null;
  readonly usageSummary?: UsageSummary | null;
}

export interface RecordToolExecutionInput {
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
  readonly nowIso?: string;
  readonly maxSteps?: number;
}

/**
 * Owner-scoped AgentRun and ToolExecutionTrace persistence contract.
 */
export interface AgentRunRepository {
  createRun(ownerId: OwnerId, input: CreateAgentRunInput): Promise<AgentRun>;
  findRunById(ownerId: OwnerId, runId: AgentRunId): Promise<AgentRun | null>;
  updateRun(
    ownerId: OwnerId,
    runId: AgentRunId,
    patch: UpdateAgentRunInput,
  ): Promise<AgentRun | null>;
  recordToolExecution(
    ownerId: OwnerId,
    input: RecordToolExecutionInput,
  ): Promise<ToolExecutionTrace>;
  listToolExecutionsByRun(ownerId: OwnerId, runId: AgentRunId): Promise<ToolExecutionTrace[]>;
}
