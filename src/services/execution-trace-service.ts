import {
  DEFAULT_AGENT_MAX_STEPS,
  type AgentRun,
  type ToolExecutionTrace,
} from "@/domain/agent-run";
import {
  asAgentRunId,
  asConversationId,
  asOwnerId,
  DomainInvariantError,
  type AgentRunId,
  type ConversationId,
  type OwnerId,
} from "@/domain/ids";
import type {
  ExecutionTracePort,
  FinishAgentRunPortInput,
  RecordToolStepPortInput,
  StartAgentRunPortInput,
} from "@/domain/ports/execution-trace-port";
import { NotFoundError, ValidationError } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import type { AgentRunRepository } from "@/repositories/agent-run-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import {
  assertValidServiceContext,
  type ServiceClock,
  type ServiceContext,
} from "./service-context";

export interface ExecutionTraceServiceDependencies {
  readonly agentRunRepository: AgentRunRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
  readonly maxSteps?: number;
  readonly logger?: Logger;
}

function parseOwner(rawOwnerId: OwnerId): OwnerId {
  try {
    return asOwnerId(rawOwnerId);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

function parseConversation(rawConversationId: ConversationId): ConversationId {
  try {
    return asConversationId(rawConversationId);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

function parseRunId(rawRunId: AgentRunId): AgentRunId {
  try {
    return asAgentRunId(rawRunId);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

/**
 * Shared application service implementing WP-1B's ExecutionTracePort over AgentRunRepository + UnitOfWork (OD-WP1D-01).
 */
export class ExecutionTraceService implements ExecutionTracePort {
  private readonly agentRunRepository: AgentRunRepository;
  private readonly unitOfWork: UnitOfWork;
  private readonly clock: ServiceClock;
  private readonly maxSteps: number;
  private readonly logger: Logger | undefined;

  constructor(deps: ExecutionTraceServiceDependencies) {
    const maxSteps = deps.maxSteps ?? DEFAULT_AGENT_MAX_STEPS;
    if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 50) {
      throw new ValidationError("maxSteps must be an integer between 1 and 50.");
    }
    this.agentRunRepository = deps.agentRunRepository;
    this.unitOfWork = deps.unitOfWork;
    this.clock = deps.clock;
    this.maxSteps = maxSteps;
    this.logger = deps.logger;
  }

  async startRun(input: StartAgentRunPortInput): Promise<AgentRun> {
    const ownerId = parseOwner(input.ownerId);
    const conversationId = parseConversation(input.conversationId);
    const requestId = typeof input.requestId === "string" ? input.requestId.trim() : "";
    if (requestId.length === 0) {
      throw new ValidationError("ExecutionTraceService.startRun requires a non-empty requestId.");
    }
    const nowIso = this.clock.nowIso();

    const run = await this.unitOfWork.runInTransaction(async () =>
      this.agentRunRepository.createRun(ownerId, {
        conversationId,
        requestId,
        nowIso,
      }),
    );

    this.logger?.info("agent_run.started", {
      ownerId,
      conversationId,
      runId: run.id,
      requestId,
    });
    return run;
  }

  async recordToolStep(input: RecordToolStepPortInput): Promise<ToolExecutionTrace> {
    const ownerId = parseOwner(input.ownerId);
    const runId = parseRunId(input.runId);
    const nowIso = this.clock.nowIso();

    const trace = await this.unitOfWork.runInTransaction(async () =>
      this.agentRunRepository.recordToolExecution(ownerId, {
        runId,
        agentId: input.agentId,
        agentVersion: input.agentVersion,
        toolId: input.toolId,
        toolVersion: input.toolVersion,
        stepIndex: input.stepIndex,
        status: input.status,
        redactedArgsSummary: input.redactedArgsSummary,
        resultSummary: input.resultSummary,
        errorCode: input.errorCode,
        durationMs: input.durationMs,
        nowIso,
        maxSteps: this.maxSteps,
      }),
    );

    this.logger?.debug("agent_run.tool_step_recorded", {
      ownerId,
      runId,
      traceId: trace.id,
      toolId: trace.toolId,
      stepIndex: trace.stepIndex,
      status: trace.status,
    });
    return trace;
  }

  async finishRun(input: FinishAgentRunPortInput): Promise<AgentRun> {
    const ownerId = parseOwner(input.ownerId);
    const runId = parseRunId(input.runId);
    const nowIso = this.clock.nowIso();

    const updated = await this.unitOfWork.runInTransaction(async () => {
      const result = await this.agentRunRepository.updateRun(ownerId, runId, {
        status: input.status,
        stepCount: input.stepCount,
        maxSteps: this.maxSteps,
        completedAt: nowIso,
        errorCode: input.errorCode,
        usageSummary: input.usageSummary,
      });
      if (result === null) {
        throw new NotFoundError("AgentRun was not found.");
      }
      return result;
    });

    this.logger?.info("agent_run.finished", {
      ownerId,
      runId: updated.id,
      status: updated.status,
      stepCount: updated.stepCount,
      errorCode: updated.errorCode,
    });
    return updated;
  }

  async getRunById(ctx: ServiceContext, runId: AgentRunId): Promise<AgentRun> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validRunId = parseRunId(runId);
    const run = await this.agentRunRepository.findRunById(ownerId, validRunId);
    if (run === null) {
      throw new NotFoundError("AgentRun was not found.");
    }
    return run;
  }

  async listToolExecutions(ctx: ServiceContext, runId: AgentRunId): Promise<ToolExecutionTrace[]> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validRunId = parseRunId(runId);
    const run = await this.agentRunRepository.findRunById(ownerId, validRunId);
    if (run === null) {
      throw new NotFoundError("AgentRun was not found.");
    }
    return this.agentRunRepository.listToolExecutionsByRun(ownerId, validRunId);
  }
}

export function createExecutionTraceService(
  deps: ExecutionTraceServiceDependencies,
): ExecutionTraceService {
  return new ExecutionTraceService(deps);
}
