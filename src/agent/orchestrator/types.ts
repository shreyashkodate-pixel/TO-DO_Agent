import type { AgentRegistry } from "@/agent/agents/agent-registry";
import type { SpecialistRunner } from "@/agent/agents/specialist-runner";
import type { ModelFactory } from "@/agent/models/model-factory";
import type { PermissionManager } from "@/agent/tools/permission-manager";
import type { ToolExecutionEngine } from "@/agent/tools/execution-engine";
import type { ToolRegistry } from "@/agent/tools/tool-registry";
import type { AgentCapability, AgentRoleId } from "@/agent/tools/types";
import type { AgentRunStatus } from "@/domain/agent-run";
import type { MessagePart } from "@/domain/conversation";
import type { TrustedRequestContext } from "@/domain/identity";
import type { AgentRunId, PendingActionId } from "@/domain/ids";
import type { ConversationHistoryPort } from "@/domain/ports/conversation-history-port";
import type { ExecutionTracePort } from "@/domain/ports/execution-trace-port";
import type { Logger } from "@/infrastructure/logger";
import type { OrchestratorRequestInput } from "@/validation/agent";

export interface OrchestratorLimits {
  readonly maxSteps: number;
  readonly maxHistoryMessages: number;
  readonly maxHopsPerRequest: number;
  readonly maxDelegationDepth: number;
  readonly runTimeoutMs: number;
  readonly maxOutputTokens: number;
}

export interface OrchestratorClock {
  nowIso(): string;
}

export interface AgentPlanHop {
  readonly agentId: AgentRoleId;
  readonly goal: string;
  readonly reason: string;
}

export interface IntentRoutingPlan {
  readonly intent: string;
  readonly hops: readonly AgentPlanHop[];
}

export type IntentRouterFn = (
  message: string,
  planLimits: { readonly maxHopsPerRequest: number; readonly maxDelegationDepth: number },
) => IntentRoutingPlan;

export interface OrchestratorDependencies {
  readonly modelFactory: ModelFactory;
  readonly agentRegistry: AgentRegistry;
  readonly toolRegistry: ToolRegistry;
  readonly permissionManager: PermissionManager;
  readonly toolExecutionEngine: ToolExecutionEngine;
  readonly specialistRunner: SpecialistRunner;
  readonly conversationHistoryPort: ConversationHistoryPort;
  readonly executionTracePort: ExecutionTracePort;
  readonly clock: OrchestratorClock;
  readonly limits?: Partial<OrchestratorLimits>;
  readonly defaultGrantedPermissions?: ReadonlySet<AgentCapability>;
  readonly intentRouter?: IntentRouterFn;
  readonly logger?: Logger;
}

export interface OrchestratorRunInput {
  readonly trustedContext: TrustedRequestContext;
  readonly request: OrchestratorRequestInput;
  readonly abortSignal?: AbortSignal;
  readonly grantedPermissions?: ReadonlySet<AgentCapability>;
}

export interface OrchestrationOutcome {
  readonly runId: AgentRunId;
  readonly status: Exclude<AgentRunStatus, "RUNNING">;
  readonly intent: string;
  readonly finalText: string;
  readonly parts: readonly MessagePart[];
  readonly agentsInvoked: readonly AgentRoleId[];
  readonly stepCount: number;
  readonly pendingConfirmations: readonly PendingActionId[];
  readonly hadToolFailure: boolean;
  readonly errorCode: string | null;
}
