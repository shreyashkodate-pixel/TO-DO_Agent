import {
  assertValidIsoTimestamp,
  DomainInvariantError,
  type AgentRunId,
  type ConversationId,
  type OwnerId,
  type ToolExecutionId,
} from "./ids";

export const AGENT_RUN_STATUSES = [
  "RUNNING",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
  "CANCELLED",
] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const TERMINAL_AGENT_RUN_STATUSES: readonly AgentRunStatus[] = [
  "COMPLETED",
  "PARTIAL",
  "FAILED",
  "CANCELLED",
];

export const TOOL_EXECUTION_STATUSES = ["STARTED", "COMPLETED", "FAILED"] as const;
export type ToolExecutionStatus = (typeof TOOL_EXECUTION_STATUSES)[number];

export const DEFAULT_AGENT_MAX_STEPS = 8;

export interface UsageSummary {
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly totalTokens?: number;
}

export interface AgentRun {
  readonly id: AgentRunId;
  readonly ownerId: OwnerId;
  readonly conversationId: ConversationId;
  readonly requestId: string;
  readonly status: AgentRunStatus;
  readonly stepCount: number;
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly errorCode: string | null;
  readonly usageSummary: UsageSummary | null;
}

export interface ToolExecutionTrace {
  readonly id: ToolExecutionId;
  readonly runId: AgentRunId;
  readonly ownerId: OwnerId;
  readonly agentId: string;
  readonly agentVersion: string;
  readonly toolId: string;
  readonly toolVersion: string;
  readonly stepIndex: number;
  readonly status: ToolExecutionStatus;
  readonly redactedArgsSummary: Record<string, unknown>;
  readonly resultSummary: Record<string, unknown> | null;
  readonly errorCode: string | null;
  readonly durationMs: number | null;
  readonly createdAt: string;
}

export interface CreateAgentRunEntityInput {
  readonly id: AgentRunId;
  readonly ownerId: OwnerId;
  readonly conversationId: ConversationId;
  readonly requestId: string;
  readonly nowIso: string;
}

export interface TransitionAgentRunInput {
  readonly status: AgentRunStatus;
  readonly stepCount?: number;
  readonly maxSteps?: number;
  readonly completedAt?: string | null;
  readonly errorCode?: string | null;
  readonly usageSummary?: UsageSummary | null;
}

export interface CreateToolExecutionTraceInput {
  readonly id: ToolExecutionId;
  readonly runId: AgentRunId;
  readonly ownerId: OwnerId;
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
  readonly nowIso: string;
  readonly maxSteps?: number;
}

function assertValidStepCount(stepCount: number, maxSteps: number): number {
  if (!Number.isInteger(stepCount) || stepCount < 0 || stepCount > maxSteps) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `stepCount (${stepCount}) must be an integer between 0 and maxSteps (${maxSteps}).`,
    );
  }
  return stepCount;
}

function assertNonEmptyString(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new DomainInvariantError("VALIDATION_ERROR", `${label} must be a non-empty string.`);
  }
  return value.trim();
}

/**
 * Creates a new RUNNING AgentRun with initial stepCount 0.
 */
export function createAgentRunEntity(input: CreateAgentRunEntityInput): AgentRun {
  const startedAt = assertValidIsoTimestamp(input.nowIso, "nowIso");
  const requestId = assertNonEmptyString(input.requestId, "requestId");
  return {
    id: input.id,
    ownerId: input.ownerId,
    conversationId: input.conversationId,
    requestId,
    status: "RUNNING",
    stepCount: 0,
    startedAt,
    completedAt: null,
    errorCode: null,
    usageSummary: null,
  };
}

/**
 * Transitions an AgentRun, enforcing terminal-state timestamps and maxSteps bounds.
 */
export function transitionAgentRun(run: AgentRun, patch: TransitionAgentRunInput): AgentRun {
  if (TERMINAL_AGENT_RUN_STATUSES.includes(run.status)) {
    throw new DomainInvariantError(
      "CONFLICT",
      `AgentRun ${run.id} is already in terminal state ${run.status}.`,
    );
  }
  if (!AGENT_RUN_STATUSES.includes(patch.status)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Unsupported AgentRun status: ${String(patch.status)}.`,
    );
  }

  const maxSteps = patch.maxSteps ?? DEFAULT_AGENT_MAX_STEPS;
  const nextStepCount = assertValidStepCount(patch.stepCount ?? run.stepCount, maxSteps);
  const isTerminal = TERMINAL_AGENT_RUN_STATUSES.includes(patch.status);

  let completedAt: string | null = null;
  if (isTerminal) {
    if (patch.completedAt === undefined || patch.completedAt === null) {
      throw new DomainInvariantError(
        "VALIDATION_ERROR",
        `Terminal AgentRun status ${patch.status} requires a non-null completedAt timestamp.`,
      );
    }
    completedAt = assertValidIsoTimestamp(patch.completedAt, "completedAt");
  } else if (patch.completedAt !== undefined && patch.completedAt !== null) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      "RUNNING AgentRun must not have a completedAt timestamp.",
    );
  }

  return {
    ...run,
    status: patch.status,
    stepCount: nextStepCount,
    completedAt,
    errorCode: patch.errorCode !== undefined ? patch.errorCode : run.errorCode,
    usageSummary:
      patch.usageSummary !== undefined
        ? patch.usageSummary === null
          ? null
          : structuredClone(patch.usageSummary)
        : run.usageSummary,
  };
}

/**
 * Constructs a validated ToolExecutionTrace with bounded stepIndex and redacted summaries.
 */
export function createToolExecutionTraceEntity(
  input: CreateToolExecutionTraceInput,
): ToolExecutionTrace {
  const createdAt = assertValidIsoTimestamp(input.nowIso, "nowIso");
  if (!TOOL_EXECUTION_STATUSES.includes(input.status)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Unsupported tool execution status: ${String(input.status)}.`,
    );
  }
  const maxSteps = input.maxSteps ?? DEFAULT_AGENT_MAX_STEPS;
  assertValidStepCount(input.stepIndex, maxSteps);

  if (
    input.durationMs !== undefined &&
    input.durationMs !== null &&
    (!Number.isFinite(input.durationMs) || input.durationMs < 0)
  ) {
    throw new DomainInvariantError("VALIDATION_ERROR", "durationMs must be non-negative.");
  }

  return {
    id: input.id,
    runId: input.runId,
    ownerId: input.ownerId,
    agentId: assertNonEmptyString(input.agentId, "agentId"),
    agentVersion: assertNonEmptyString(input.agentVersion, "agentVersion"),
    toolId: assertNonEmptyString(input.toolId, "toolId"),
    toolVersion: assertNonEmptyString(input.toolVersion, "toolVersion"),
    stepIndex: input.stepIndex,
    status: input.status,
    redactedArgsSummary: structuredClone(input.redactedArgsSummary),
    resultSummary:
      input.resultSummary !== undefined && input.resultSummary !== null
        ? structuredClone(input.resultSummary)
        : null,
    errorCode: input.errorCode ?? null,
    durationMs: input.durationMs ?? null,
    createdAt,
  };
}
