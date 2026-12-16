import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import {
  createAgentRunEntity,
  createToolExecutionTraceEntity,
  transitionAgentRun,
  type AgentRun,
  type ToolExecutionTrace,
} from "@/domain/agent-run";
import {
  asAgentRunId,
  asConversationId,
  asOwnerId,
  asToolExecutionId,
  type AgentRunId,
  type OwnerId,
} from "@/domain/ids";
import { NotFoundError } from "@/infrastructure/errors";
import type {
  AgentRunRepository,
  CreateAgentRunInput,
  RecordToolExecutionInput,
  UpdateAgentRunInput,
} from "../agent-run-repository";
import {
  isValidUuid,
  mapDomainErrorToAppError,
  PostgresOwnerScope,
  redactTraceRecord,
  toNullableUtcIso,
  toUtcIso,
} from "./pg-scope";
import { agentRuns, conversations, toolExecutions } from "./schema";

type AgentRunRow = typeof agentRuns.$inferSelect;
type ToolExecutionRow = typeof toolExecutions.$inferSelect;

function toDomainAgentRun(row: AgentRunRow): AgentRun {
  return {
    id: asAgentRunId(row.id),
    ownerId: asOwnerId(row.ownerId),
    conversationId: asConversationId(row.conversationId),
    requestId: row.requestId,
    status: row.status,
    stepCount: row.stepCount,
    startedAt: toUtcIso(row.startedAt),
    completedAt: toNullableUtcIso(row.completedAt),
    errorCode: row.errorCode,
    usageSummary: row.usageSummary !== null ? structuredClone(row.usageSummary) : null,
  };
}

function toDomainToolExecution(row: ToolExecutionRow): ToolExecutionTrace {
  return {
    id: asToolExecutionId(row.id),
    runId: asAgentRunId(row.runId),
    ownerId: asOwnerId(row.ownerId),
    agentId: row.agentId,
    agentVersion: row.agentVersion,
    toolId: row.toolId,
    toolVersion: row.toolVersion,
    stepIndex: row.stepIndex,
    status: row.status,
    redactedArgsSummary: structuredClone(row.redactedArgsSummary),
    resultSummary: row.resultSummary !== null ? structuredClone(row.resultSummary) : null,
    errorCode: row.errorCode,
    durationMs: row.durationMs,
    createdAt: toUtcIso(row.createdAt),
  };
}

/**
 * Persistent PostgreSQL/Drizzle AgentRunRepository storing owner-scoped execution traces
 * with strict secret/URI redaction.
 */
export class DrizzleAgentRunRepository implements AgentRunRepository {
  private readonly scope: PostgresOwnerScope;

  constructor(scope: PostgresOwnerScope) {
    this.scope = scope;
  }

  async createRun(ownerId: OwnerId, input: CreateAgentRunInput): Promise<AgentRun> {
    if (!isValidUuid(input.conversationId)) {
      throw new NotFoundError("Conversation for agent run was not found.");
    }

    const nowIso = input.nowIso ?? new Date().toISOString();
    let entity: AgentRun;
    try {
      entity = createAgentRunEntity({
        id: asAgentRunId(randomUUID()),
        ownerId,
        conversationId: input.conversationId,
        requestId: input.requestId,
        nowIso,
      });
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      const [convRow] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(eq(conversations.ownerId, validOwnerId), eq(conversations.id, entity.conversationId)),
        )
        .limit(1);

      if (convRow === undefined) {
        throw new NotFoundError("Conversation for agent run was not found.");
      }

      const [inserted] = await db
        .insert(agentRuns)
        .values({
          id: entity.id,
          ownerId: validOwnerId,
          conversationId: entity.conversationId,
          requestId: entity.requestId,
          status: entity.status,
          stepCount: entity.stepCount,
          startedAt: new Date(entity.startedAt),
          completedAt: null,
          errorCode: null,
          usageSummary: null,
        })
        .returning();

      return toDomainAgentRun(inserted!);
    });
  }

  async findRunById(ownerId: OwnerId, runId: AgentRunId): Promise<AgentRun | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(runId)) {
        return null;
      }

      const [row] = await db
        .select()
        .from(agentRuns)
        .where(and(eq(agentRuns.ownerId, validOwnerId), eq(agentRuns.id, runId)))
        .limit(1);

      return row !== undefined ? toDomainAgentRun(row) : null;
    });
  }

  async updateRun(
    ownerId: OwnerId,
    runId: AgentRunId,
    patch: UpdateAgentRunInput,
  ): Promise<AgentRun | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(runId)) {
        return null;
      }

      const [existingRow] = await db
        .select()
        .from(agentRuns)
        .where(and(eq(agentRuns.ownerId, validOwnerId), eq(agentRuns.id, runId)))
        .for("update")
        .limit(1);

      if (existingRow === undefined) {
        return null;
      }

      const existing = toDomainAgentRun(existingRow);
      let updated: AgentRun;
      try {
        updated = transitionAgentRun(existing, patch);
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      const [saved] = await db
        .update(agentRuns)
        .set({
          status: updated.status,
          stepCount: updated.stepCount,
          completedAt: updated.completedAt !== null ? new Date(updated.completedAt) : null,
          errorCode: updated.errorCode,
          usageSummary: updated.usageSummary,
        })
        .where(and(eq(agentRuns.ownerId, validOwnerId), eq(agentRuns.id, runId)))
        .returning();

      return saved !== undefined ? toDomainAgentRun(saved) : null;
    });
  }

  async recordToolExecution(
    ownerId: OwnerId,
    input: RecordToolExecutionInput,
  ): Promise<ToolExecutionTrace> {
    if (!isValidUuid(input.runId)) {
      throw new NotFoundError("AgentRun for tool execution trace was not found.");
    }

    const nowIso = input.nowIso ?? new Date().toISOString();
    const redactedArgs = redactTraceRecord(input.redactedArgsSummary);
    const redactedResult =
      input.resultSummary !== undefined && input.resultSummary !== null
        ? redactTraceRecord(input.resultSummary)
        : null;

    let entity: ToolExecutionTrace;
    try {
      entity = createToolExecutionTraceEntity({
        id: asToolExecutionId(randomUUID()),
        runId: input.runId,
        ownerId,
        agentId: input.agentId,
        agentVersion: input.agentVersion,
        toolId: input.toolId,
        toolVersion: input.toolVersion,
        stepIndex: input.stepIndex,
        status: input.status,
        redactedArgsSummary: redactedArgs,
        resultSummary: redactedResult,
        errorCode: input.errorCode,
        durationMs: input.durationMs,
        nowIso,
        maxSteps: input.maxSteps,
      });
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      const [runRow] = await db
        .select({ id: agentRuns.id })
        .from(agentRuns)
        .where(and(eq(agentRuns.ownerId, validOwnerId), eq(agentRuns.id, entity.runId)))
        .limit(1);

      if (runRow === undefined) {
        throw new NotFoundError("AgentRun for tool execution trace was not found.");
      }

      const [inserted] = await db
        .insert(toolExecutions)
        .values({
          id: entity.id,
          runId: entity.runId,
          ownerId: validOwnerId,
          agentId: entity.agentId,
          agentVersion: entity.agentVersion,
          toolId: entity.toolId,
          toolVersion: entity.toolVersion,
          stepIndex: entity.stepIndex,
          status: entity.status,
          redactedArgsSummary: entity.redactedArgsSummary,
          resultSummary: entity.resultSummary,
          errorCode: entity.errorCode,
          durationMs: entity.durationMs,
          createdAt: new Date(entity.createdAt),
        })
        .returning();

      return toDomainToolExecution(inserted!);
    });
  }

  async listToolExecutionsByRun(
    ownerId: OwnerId,
    runId: AgentRunId,
  ): Promise<ToolExecutionTrace[]> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(runId)) {
        return [];
      }

      const [runRow] = await db
        .select({ id: agentRuns.id })
        .from(agentRuns)
        .where(and(eq(agentRuns.ownerId, validOwnerId), eq(agentRuns.id, runId)))
        .limit(1);

      if (runRow === undefined) {
        return [];
      }

      const rows = await db
        .select()
        .from(toolExecutions)
        .where(and(eq(toolExecutions.ownerId, validOwnerId), eq(toolExecutions.runId, runId)))
        .orderBy(
          asc(toolExecutions.stepIndex),
          asc(toolExecutions.createdAt),
          asc(toolExecutions.id),
        );

      return rows.map(toDomainToolExecution);
    });
  }
}
