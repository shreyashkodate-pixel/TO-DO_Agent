import {
  createAgentRunEntity,
  createToolExecutionTraceEntity,
  transitionAgentRun,
  type AgentRun,
  type ToolExecutionTrace,
} from "@/domain/agent-run";
import type { Conversation } from "@/domain/conversation";
import { asAgentRunId, asToolExecutionId, type AgentRunId, type OwnerId } from "@/domain/ids";
import { NotFoundError } from "@/infrastructure/errors";
import type {
  AgentRunRepository,
  CreateAgentRunInput,
  RecordToolExecutionInput,
  UpdateAgentRunInput,
} from "../agent-run-repository";
import type { InMemoryStore } from "./in-memory-store";
import { mapDomainErrorToAppError } from "./in-memory-task-repository";

/**
 * Owner-scoped in-memory AgentRunRepository tracking agent runs and tool execution traces.
 */
export class InMemoryAgentRunRepository implements AgentRunRepository {
  private readonly store: InMemoryStore;

  constructor(store: InMemoryStore) {
    this.store = store;
  }

  async createRun(ownerId: OwnerId, input: CreateAgentRunInput): Promise<AgentRun> {
    return this.store.executeScoped((ctx) => {
      const conversation = ctx.getRecord<Conversation>("conversations", input.conversationId);
      if (conversation === null || conversation.ownerId !== ownerId) {
        throw new NotFoundError("Conversation for agent run was not found.");
      }

      const id = asAgentRunId(this.store.nextId());
      const nowIso = input.nowIso ?? this.store.nowIso();

      let run: AgentRun;
      try {
        run = createAgentRunEntity({
          id,
          ownerId,
          conversationId: input.conversationId,
          requestId: input.requestId,
          nowIso,
        });
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("agentRuns", run.id, run);
      return structuredClone(run);
    });
  }

  async findRunById(ownerId: OwnerId, runId: AgentRunId): Promise<AgentRun | null> {
    return this.store.executeScoped((ctx) => {
      const run = ctx.getRecord<AgentRun>("agentRuns", runId);
      if (run === null || run.ownerId !== ownerId) {
        return null;
      }
      return run;
    });
  }

  async updateRun(
    ownerId: OwnerId,
    runId: AgentRunId,
    patch: UpdateAgentRunInput,
  ): Promise<AgentRun | null> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<AgentRun>("agentRuns", runId);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }

      let updated: AgentRun;
      try {
        updated = transitionAgentRun(existing, patch);
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("agentRuns", runId, updated);
      return structuredClone(updated);
    });
  }

  async recordToolExecution(
    ownerId: OwnerId,
    input: RecordToolExecutionInput,
  ): Promise<ToolExecutionTrace> {
    return this.store.executeScoped((ctx) => {
      const run = ctx.getRecord<AgentRun>("agentRuns", input.runId);
      if (run === null || run.ownerId !== ownerId) {
        throw new NotFoundError("AgentRun for tool execution trace was not found.");
      }

      const id = asToolExecutionId(this.store.nextId());
      const nowIso = input.nowIso ?? this.store.nowIso();

      let trace: ToolExecutionTrace;
      try {
        trace = createToolExecutionTraceEntity({
          id,
          runId: input.runId,
          ownerId,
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
          maxSteps: input.maxSteps,
        });
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("toolExecutions", trace.id, trace);
      return structuredClone(trace);
    });
  }

  async listToolExecutionsByRun(
    ownerId: OwnerId,
    runId: AgentRunId,
  ): Promise<ToolExecutionTrace[]> {
    return this.store.executeScoped((ctx) => {
      const run = ctx.getRecord<AgentRun>("agentRuns", runId);
      if (run === null || run.ownerId !== ownerId) {
        return [];
      }

      const traces = ctx.listRecords<ToolExecutionTrace>(
        "toolExecutions",
        (trace) => trace.ownerId === ownerId && trace.runId === runId,
      );

      traces.sort((a, b) => {
        if (a.stepIndex !== b.stepIndex) {
          return a.stepIndex - b.stepIndex;
        }
        if (a.createdAt !== b.createdAt) {
          return a.createdAt < b.createdAt ? -1 : 1;
        }
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });

      return traces;
    });
  }
}
