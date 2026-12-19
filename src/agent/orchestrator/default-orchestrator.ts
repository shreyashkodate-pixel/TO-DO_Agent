import { AgentRegistry, createAgentRegistry } from "@/agent/agents/agent-registry";
import { createSpecialistRunner, SpecialistRunner } from "@/agent/agents/specialist-runner";
import { createGeminiProviderAdapter } from "@/agent/models/gemini-provider";
export { synthesizeGeminiSpeech, synthesizeMockSpeech } from "@/agent/models/gemini-tts";
import { createModelFactory, type ModelFactory } from "@/agent/models/model-factory";
import type { MockModelScenario, ProviderModelAdapter } from "@/agent/models/types";
import { createToolExecutionEngine, ToolExecutionEngine } from "@/agent/tools/execution-engine";
import { createP0TaskTools, type P0TaskToolsDependencies } from "@/agent/tools/p0-task-tools";
import { createPermissionManager, PermissionManager } from "@/agent/tools/permission-manager";
import { createToolRegistry, ToolRegistry } from "@/agent/tools/tool-registry";
import type { AgentCapability } from "@/agent/tools/types";
import type { ConversationHistoryPort } from "@/domain/ports/conversation-history-port";
import type { ExecutionTracePort } from "@/domain/ports/execution-trace-port";
import type { AppEnv } from "@/infrastructure/env";
import { ModelUnavailableError } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import { createMainOrchestrator, MainOrchestrator } from "./main-orchestrator";
import type { IntentRouterFn, OrchestratorClock, OrchestratorLimits } from "./types";

export interface DefaultOrchestratorRuntimeDependencies {
  readonly taskToolsDeps: P0TaskToolsDependencies;
  readonly conversationHistoryPort: ConversationHistoryPort;
  readonly executionTracePort: ExecutionTracePort;
  readonly env: Pick<AppEnv, "aiMode" | "agentMaxSteps" | "conversationMaxMessages"> &
    Partial<Pick<AppEnv, "geminiApiKey" | "geminiModel">>;
  readonly clock?: OrchestratorClock;
  readonly logger?: Logger;
  readonly modelFactory?: ModelFactory;
  readonly mockScenarios?: readonly MockModelScenario[];
  readonly defaultResponseChunks?: readonly string[];
  readonly defaultGrantedPermissions?: ReadonlySet<AgentCapability>;
  readonly intentRouter?: IntentRouterFn;
  readonly limits?: Partial<OrchestratorLimits>;
}

export interface DefaultOrchestratorRuntime {
  readonly modelFactory: ModelFactory;
  readonly toolRegistry: ToolRegistry;
  readonly permissionManager: PermissionManager;
  readonly toolExecutionEngine: ToolExecutionEngine;
  readonly agentRegistry: AgentRegistry;
  readonly specialistRunner: SpecialistRunner;
  readonly orchestrator: MainOrchestrator;
}

/**
 * Composes ModelFactory (AI_MODE=mock or AI_MODE=gemini), 10 P0 Task tools, 8 specialized agents,
 * PermissionManager, ToolExecutionEngine, and MainOrchestrator within WP-1D layer boundaries.
 */
export function createDefaultOrchestratorRuntime(
  deps: DefaultOrchestratorRuntimeDependencies,
): DefaultOrchestratorRuntime {
  if (deps.env.aiMode !== "mock" && deps.env.aiMode !== "gemini") {
    throw new ModelUnavailableError("AI_MODE must be either 'mock' or 'gemini'.");
  }

  const clock: OrchestratorClock = deps.clock ?? {
    nowIso: () => new Date().toISOString(),
  };

  let modelFactory: ModelFactory;
  if (deps.modelFactory) {
    modelFactory = deps.modelFactory;
  } else if (deps.env.aiMode === "gemini") {
    if (!deps.env.geminiApiKey) {
      throw new ModelUnavailableError("GEMINI_API_KEY is required when AI_MODE is 'gemini'.");
    }
    const adapters = new Map<string, ProviderModelAdapter>([
      ["gemini", createGeminiProviderAdapter(deps.env.geminiApiKey)],
    ]);
    modelFactory = createModelFactory({
      config: {
        mode: "provider",
        providerId: "gemini",
        modelId: deps.env.geminiModel ?? "gemini-3.5-flash-lite",
        allowLiveProviders: true,
      },
      providerAdapters: adapters,
    });
  } else {
    modelFactory = createModelFactory({
      config: { mode: "mock", allowLiveProviders: false },
      scenarios: deps.mockScenarios,
      defaultResponseChunks: deps.defaultResponseChunks,
    });
  }

  const tools = createP0TaskTools(deps.taskToolsDeps);
  const toolRegistry = createToolRegistry(tools);
  const permissionManager = createPermissionManager();
  const toolExecutionEngine = createToolExecutionEngine({
    registry: toolRegistry,
    permissionManager,
    logger: deps.logger,
  });

  const agentRegistry = createAgentRegistry();
  const specialistRunner = createSpecialistRunner({
    modelFactory,
    toolRegistry,
    permissionManager,
    toolExecutionEngine,
    logger: deps.logger,
  });

  const orchestrator = createMainOrchestrator({
    modelFactory,
    agentRegistry,
    toolRegistry,
    permissionManager,
    toolExecutionEngine,
    specialistRunner,
    conversationHistoryPort: deps.conversationHistoryPort,
    executionTracePort: deps.executionTracePort,
    clock,
    logger: deps.logger,
    defaultGrantedPermissions: deps.defaultGrantedPermissions,
    intentRouter: deps.intentRouter,
    limits: {
      maxSteps: deps.env.agentMaxSteps,
      maxHistoryMessages: deps.env.conversationMaxMessages,
      ...deps.limits,
    },
  });

  return {
    modelFactory,
    toolRegistry,
    permissionManager,
    toolExecutionEngine,
    agentRegistry,
    specialistRunner,
    orchestrator,
  };
}
