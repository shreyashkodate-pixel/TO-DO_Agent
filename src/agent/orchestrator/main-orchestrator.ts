import { createUIMessageStream, type InferUIMessageChunk } from "ai";
import { normalizeModelError } from "@/agent/models/types";
import { AGENT_CAPABILITIES, type AgentCapability, type AgentRoleId } from "@/agent/tools/types";
import { DEFAULT_AGENT_MAX_STEPS } from "@/domain/agent-run";
import { DEFAULT_CONVERSATION_MAX_MESSAGES, type MessagePart } from "@/domain/conversation";
import {
  asAgentRunId,
  asConversationId,
  asOwnerId,
  DomainInvariantError,
  type AgentRunId,
  type ConversationId,
  type OwnerId,
  type PendingActionId,
} from "@/domain/ids";
import {
  ERROR_CODES,
  NotFoundError,
  toSafeErrorPayload,
  ValidationError,
} from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import { assertValidIanaTimezone } from "@/lib/date-time";
import { validateWithSchema } from "@/validation/common";
import { orchestratorRequestSchema } from "@/validation/agent";
import { defaultClassifyIntent, validateRoutingPlan } from "./intent-router";
import { StreamEventSequencer, type AppUIMessage } from "./stream-events";
import type {
  IntentRouterFn,
  OrchestrationOutcome,
  OrchestratorDependencies,
  OrchestratorLimits,
  OrchestratorRunInput,
} from "./types";

const DEFAULT_MAX_HOPS = 3;
const DEFAULT_MAX_DELEGATION_DEPTH = 2;
const DEFAULT_RUN_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 2048;

function resolveValidatedLimits(overrides?: Partial<OrchestratorLimits>): OrchestratorLimits {
  const limits: OrchestratorLimits = {
    maxSteps: overrides?.maxSteps ?? DEFAULT_AGENT_MAX_STEPS,
    maxHistoryMessages: overrides?.maxHistoryMessages ?? DEFAULT_CONVERSATION_MAX_MESSAGES,
    maxHopsPerRequest: overrides?.maxHopsPerRequest ?? DEFAULT_MAX_HOPS,
    maxDelegationDepth: overrides?.maxDelegationDepth ?? DEFAULT_MAX_DELEGATION_DEPTH,
    runTimeoutMs: overrides?.runTimeoutMs ?? DEFAULT_RUN_TIMEOUT_MS,
    maxOutputTokens: overrides?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
  };

  if (!Number.isInteger(limits.maxSteps) || limits.maxSteps < 1 || limits.maxSteps > 50) {
    throw new ValidationError("Orchestrator maxSteps must be an integer between 1 and 50.");
  }
  if (
    !Number.isInteger(limits.maxHistoryMessages) ||
    limits.maxHistoryMessages < 1 ||
    limits.maxHistoryMessages > 200
  ) {
    throw new ValidationError(
      "Orchestrator maxHistoryMessages must be an integer between 1 and 200.",
    );
  }
  if (
    !Number.isInteger(limits.maxHopsPerRequest) ||
    limits.maxHopsPerRequest < 1 ||
    limits.maxHopsPerRequest > 8
  ) {
    throw new ValidationError("Orchestrator maxHopsPerRequest must be between 1 and 8.");
  }
  if (!Number.isInteger(limits.maxDelegationDepth) || limits.maxDelegationDepth < 1) {
    throw new ValidationError("Orchestrator maxDelegationDepth must be at least 1.");
  }
  if (!Number.isFinite(limits.runTimeoutMs) || limits.runTimeoutMs < 50) {
    throw new ValidationError("Orchestrator runTimeoutMs must be at least 50 ms.");
  }

  return limits;
}

function validateInputIds(input: OrchestratorRunInput): {
  readonly ownerId: OwnerId;
  readonly conversationId: ConversationId;
  readonly requestId: string;
  readonly timezone: string;
  readonly message: string;
  readonly clientRequestId: string | null;
} {
  try {
    const ownerId = asOwnerId(input.trustedContext.identity.ownerId);
    const timezone = assertValidIanaTimezone(input.trustedContext.timezone);
    const requestId =
      typeof input.trustedContext.requestId === "string"
        ? input.trustedContext.requestId.trim()
        : "";
    if (requestId.length === 0) {
      throw new ValidationError("TrustedRequestContext.requestId must be non-empty.");
    }

    const parsedReq = validateWithSchema(orchestratorRequestSchema, input.request);
    if (!parsedReq.ok) {
      throw ValidationError.fromIssues(parsedReq.issues, "Invalid orchestrator chat request.");
    }

    return {
      ownerId,
      conversationId: asConversationId(parsedReq.data.conversationId),
      requestId,
      timezone,
      message: parsedReq.data.message,
      clientRequestId: parsedReq.data.clientRequestId ?? null,
    };
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

/**
 * Custom application-owned MainOrchestrator coordinating intent routing, bounded multi-agent
 * handoffs, step/cycle limits, 3-layer streaming, ConversationHistoryPort, and ExecutionTracePort.
 * Never imports src/services or src/repositories directly.
 */
export class MainOrchestrator {
  private readonly deps: OrchestratorDependencies;
  private readonly limits: OrchestratorLimits;
  private readonly defaultPermissions: ReadonlySet<AgentCapability>;
  private readonly intentRouter: IntentRouterFn;
  private readonly logger: Logger | undefined;

  constructor(deps: OrchestratorDependencies) {
    this.deps = deps;
    this.limits = resolveValidatedLimits(deps.limits);
    this.defaultPermissions =
      deps.defaultGrantedPermissions ?? new Set<AgentCapability>(AGENT_CAPABILITIES);
    this.intentRouter = deps.intentRouter ?? defaultClassifyIntent;
    this.logger = deps.logger;
  }

  getLimits(): OrchestratorLimits {
    return { ...this.limits };
  }

  private async safeStartTraceRun(params: {
    readonly ownerId: OwnerId;
    readonly conversationId: ConversationId;
    readonly requestId: string;
  }): Promise<{ readonly runId: AgentRunId; readonly persisted: boolean }> {
    try {
      const started = await this.deps.executionTracePort.startRun(params);
      return { runId: started.id, persisted: true };
    } catch (err) {
      this.logger?.warn("orchestrator.start_trace_failed", {
        ownerId: params.ownerId,
        conversationId: params.conversationId,
        requestId: params.requestId,
        error: err instanceof Error ? err.message : "Trace start failed",
      });
      return {
        runId: asAgentRunId(`ephemeral-${params.requestId}`),
        persisted: false,
      };
    }
  }

  private async safeFinishTraceRun(params: {
    readonly persisted: boolean;
    readonly ownerId: OwnerId;
    readonly runId: AgentRunId;
    readonly status: Exclude<OrchestrationOutcome["status"], never>;
    readonly stepCount: number;
    readonly errorCode: string | null;
    readonly totalTokens?: number;
  }): Promise<void> {
    if (!params.persisted) {
      return;
    }
    try {
      await this.deps.executionTracePort.finishRun({
        ownerId: params.ownerId,
        runId: params.runId,
        status: params.status,
        stepCount: Math.min(params.stepCount, this.limits.maxSteps),
        errorCode: params.errorCode,
        usageSummary:
          params.totalTokens !== undefined ? { totalTokens: params.totalTokens } : undefined,
      });
    } catch (err) {
      this.logger?.warn("orchestrator.finish_trace_failed", {
        ownerId: params.ownerId,
        runId: params.runId,
        error: err instanceof Error ? err.message : "Trace finish failed",
      });
    }
  }

  /**
   * Executes orchestration and emits a framework-independent Vercel AI SDK ReadableStream<UIMessageChunk>
   * alongside a promise resolving to the terminal OrchestrationOutcome.
   */
  stream(input: OrchestratorRunInput): {
    readonly stream: ReadableStream<InferUIMessageChunk<AppUIMessage>>;
    readonly outcome: Promise<OrchestrationOutcome>;
  } {
    let resolveOutcome!: (value: OrchestrationOutcome) => void;
    let rejectOutcome!: (reason?: unknown) => void;
    const outcomePromise = new Promise<OrchestrationOutcome>((res, rej) => {
      resolveOutcome = res;
      rejectOutcome = rej;
    });

    const stream = createUIMessageStream<AppUIMessage>({
      onError: (err) => toSafeErrorPayload(err).error.message,
      execute: async ({ writer }) => {
        let validInput: ReturnType<typeof validateInputIds>;
        try {
          validInput = validateInputIds(input);
        } catch (err) {
          rejectOutcome(err);
          throw err;
        }

        const { ownerId, conversationId, requestId, timezone, message, clientRequestId } =
          validInput;
        const grantedPermissions = input.grantedPermissions ?? this.defaultPermissions;

        // Enforce ownership before loading/starting anything on a foreign or missing conversation
        let history;
        try {
          history = await this.deps.conversationHistoryPort.loadBoundedHistory(
            ownerId,
            conversationId,
            this.limits.maxHistoryMessages,
          );
        } catch (err) {
          rejectOutcome(err);
          throw err;
        }

        const traceInfo = await this.safeStartTraceRun({ ownerId, conversationId, requestId });
        const runId = traceInfo.runId;
        const sequencer = new StreamEventSequencer(runId, () => this.deps.clock.nowIso());

        const runAbortController = new AbortController();
        const onParentAbort = (): void => {
          runAbortController.abort(input.abortSignal?.reason);
        };
        if (input.abortSignal?.aborted) {
          runAbortController.abort(input.abortSignal.reason);
        } else {
          input.abortSignal?.addEventListener("abort", onParentAbort, { once: true });
        }

        let timedOut = false;
        const timeoutHandle = setTimeout(() => {
          timedOut = true;
          runAbortController.abort(new Error("Orchestration timed out."));
        }, this.limits.runTimeoutMs);

        writer.write({
          type: "start",
          messageMetadata: { runId, conversationId, requestId },
        });

        const collectedParts: MessagePart[] = [];
        const agentsInvoked: AgentRoleId[] = [];
        const pendingConfirmations: PendingActionId[] = [];
        const textSegments: string[] = [];
        let totalSteps = 0;
        let totalTokens = 0;
        let hasTokens = false;
        let hadToolFailure = false;
        let intentName = "unknown";
        let finalStatus: OrchestrationOutcome["status"] = "COMPLETED";
        let errorCode: string | null = null;

        try {
          const plan = this.intentRouter(message, {
            maxHopsPerRequest: this.limits.maxHopsPerRequest,
            maxDelegationDepth: this.limits.maxDelegationDepth,
          });
          intentName = plan.intent;
          validateRoutingPlan(plan, {
            maxHopsPerRequest: this.limits.maxHopsPerRequest,
            maxDelegationDepth: this.limits.maxDelegationDepth,
          });

          for (let hopIdx = 0; hopIdx < plan.hops.length; hopIdx++) {
            const hop = plan.hops[hopIdx]!;
            const agent = this.deps.agentRegistry.getById(hop.agentId);
            if (agent === undefined) {
              throw new NotFoundError(`Registered specialist agent "${hop.agentId}" not found.`);
            }

            if (runAbortController.signal.aborted || totalSteps >= this.limits.maxSteps) {
              finalStatus = runAbortController.signal.aborted
                ? timedOut
                  ? "FAILED"
                  : "CANCELLED"
                : textSegments.length > 0 || collectedParts.length > 0
                  ? "PARTIAL"
                  : "FAILED";
              if (timedOut) {
                errorCode = ERROR_CODES.MODEL_UNAVAILABLE;
              } else if (totalSteps >= this.limits.maxSteps) {
                errorCode = ERROR_CODES.INTERNAL;
              }
              break;
            }

            agentsInvoked.push(agent.id);

            const startEvent = sequencer.buildAgentActivityChunk({
              eventType: "agent.started",
              agentId: agent.id,
              agentVersion: agent.version,
              stepIndex: Math.min(totalSteps, this.limits.maxSteps - 1),
              summary: `${agent.name} started: ${hop.reason}`,
            });
            writer.write(startEvent);
            collectedParts.push({
              type: "agent-event",
              eventType: "agent.started",
              agentId: agent.id,
              summary: startEvent.data.summary,
            });

            const priorContextSummary =
              textSegments.length > 0
                ? `${hop.goal}\n\nPrevious specialist findings:\n${textSegments.join("\n")}`
                : hop.goal;

            const specialistResult = await this.deps.specialistRunner.run({
              agent,
              goal: priorContextSummary,
              identity: input.trustedContext.identity,
              ownerId,
              conversationId,
              requestId,
              runId: traceInfo.persisted ? runId : null,
              timezone,
              nowIso: this.deps.clock.nowIso(),
              grantedPermissions,
              historyMessages: history,
              remainingStepBudget: this.limits.maxSteps - totalSteps,
              startingStepIndex: Math.min(totalSteps, this.limits.maxSteps - 1),
              maxOutputTokens: this.limits.maxOutputTokens,
              abortSignal: runAbortController.signal,
              executionTracePort: traceInfo.persisted ? this.deps.executionTracePort : undefined,
              writer: {
                write: (chunk) => {
                  writer.write(chunk as InferUIMessageChunk<AppUIMessage>);
                },
              },
              onToolLifecycleEvent: (toolEvt) => {
                writer.write(sequencer.buildToolLifecycleChunk(toolEvt));
              },
            });

            totalSteps = Math.min(
              this.limits.maxSteps,
              totalSteps + specialistResult.stepsExecuted,
            );
            if (specialistResult.totalTokens !== undefined) {
              totalTokens += specialistResult.totalTokens;
              hasTokens = true;
            }
            if (specialistResult.hadToolFailure) {
              hadToolFailure = true;
            }
            pendingConfirmations.push(...specialistResult.pendingConfirmations);
            collectedParts.push(...specialistResult.parts);

            if (specialistResult.text.length > 0) {
              textSegments.push(specialistResult.text);
            }

            const completedEvent = sequencer.buildAgentActivityChunk({
              eventType: "agent.completed",
              agentId: agent.id,
              agentVersion: agent.version,
              stepIndex: Math.max(0, totalSteps - 1),
              summary: specialistResult.aborted
                ? `${agent.name} aborted.`
                : specialistResult.error !== null
                  ? `${agent.name} finished with error (${specialistResult.error.code}).`
                  : `${agent.name} completed.`,
            });
            writer.write(completedEvent);
            collectedParts.push({
              type: "agent-event",
              eventType: "agent.completed",
              agentId: agent.id,
              summary: completedEvent.data.summary,
            });

            if (specialistResult.aborted || runAbortController.signal.aborted) {
              if (timedOut && pendingConfirmations.length > 0) {
                const uniqueIds = [...new Set(pendingConfirmations)];
                const recoveryId = `confirm-recovery-${runId}`;
                const recoveryText = `Deletion has NOT been executed yet. Confirmation is required before deleting (confirmationId: ${uniqueIds.join(", ")}). Please confirm or cancel to proceed.`;
                writer.write({ type: "text-start", id: recoveryId });
                writer.write({ type: "text-delta", id: recoveryId, delta: recoveryText });
                writer.write({ type: "text-end", id: recoveryId });
                textSegments.push(recoveryText);
                collectedParts.push({ type: "text", text: recoveryText });
                finalStatus = "PARTIAL";
                errorCode = ERROR_CODES.MODEL_UNAVAILABLE;
                writer.write({
                  type: "error",
                  errorText:
                    "The orchestration request timed out after creating a pending confirmation.",
                });
              } else {
                finalStatus = timedOut ? "FAILED" : "CANCELLED";
                errorCode = timedOut ? ERROR_CODES.MODEL_UNAVAILABLE : null;
                if (timedOut) {
                  writer.write({
                    type: "error",
                    errorText: "The orchestration request timed out.",
                  });
                }
              }
              break;
            }

            if (specialistResult.error !== null) {
              errorCode = specialistResult.error.code;
              finalStatus =
                textSegments.length > 0 || collectedParts.some((p) => p.type === "tool-result")
                  ? "PARTIAL"
                  : "FAILED";
              writer.write({
                type: "error",
                errorText: specialistResult.error.message,
              });
              break;
            }
          }
        } catch (err) {
          const appErr =
            err instanceof ValidationError || err instanceof NotFoundError
              ? err
              : normalizeModelError(err).appError;
          errorCode = appErr.code;
          finalStatus = textSegments.length > 0 || collectedParts.length > 0 ? "PARTIAL" : "FAILED";
          writer.write({
            type: "error",
            errorText: toSafeErrorPayload(appErr).error.message,
          });
        } finally {
          clearTimeout(timeoutHandle);
          input.abortSignal?.removeEventListener("abort", onParentAbort);
        }

        const finalText = textSegments.join("\n\n");

        // Persist user turn + any non-empty assistant/tool/event parts (FR-CONV-004, FR-STREAM-004/005)
        try {
          const turnMessages: Array<{
            readonly role: "user" | "assistant";
            readonly parts: readonly MessagePart[];
            readonly clientRequestId?: string | null;
          }> = [
            {
              role: "user",
              parts: [{ type: "text", text: message }],
              clientRequestId,
            },
          ];

          if (collectedParts.length > 0) {
            turnMessages.push({
              role: "assistant",
              parts: collectedParts,
              clientRequestId,
            });
          }

          await this.deps.conversationHistoryPort.persistTurnMessages(
            ownerId,
            conversationId,
            turnMessages,
          );
        } catch (persistErr) {
          this.logger?.warn("orchestrator.persist_turn_failed", {
            ownerId,
            conversationId,
            runId,
            error: persistErr instanceof Error ? persistErr.message : "Persist failed",
          });
        }

        await this.safeFinishTraceRun({
          persisted: traceInfo.persisted,
          ownerId,
          runId,
          status: finalStatus,
          stepCount: totalSteps,
          errorCode,
          totalTokens: hasTokens ? totalTokens : undefined,
        });

        writer.write({
          type: "finish",
          finishReason:
            finalStatus === "COMPLETED" ? "stop" : finalStatus === "CANCELLED" ? "other" : "error",
          messageMetadata: { runId, conversationId, requestId },
        });

        resolveOutcome({
          runId,
          status: finalStatus,
          intent: intentName,
          finalText,
          parts: collectedParts,
          agentsInvoked,
          stepCount: totalSteps,
          pendingConfirmations,
          hadToolFailure,
          errorCode,
        });
      },
    });

    return {
      stream,
      outcome: outcomePromise,
    };
  }

  /**
   * Executes orchestration to completion and returns the resolved OrchestrationOutcome.
   */
  async run(input: OrchestratorRunInput): Promise<OrchestrationOutcome> {
    const { stream, outcome } = this.stream(input);
    const reader = stream.getReader();
    try {
      while (true) {
        const { done } = await reader.read();
        if (done) {
          break;
        }
      }
    } finally {
      reader.releaseLock();
    }
    return outcome;
  }
}

export function createMainOrchestrator(deps: OrchestratorDependencies): MainOrchestrator {
  return new MainOrchestrator(deps);
}
