import type { AppEnv } from "@/infrastructure/env";
import type { Logger } from "@/infrastructure/logger";
import type { AgentRunRepository } from "@/repositories/agent-run-repository";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import { InMemoryAgentRunRepository } from "@/repositories/in-memory/in-memory-agent-run-repository";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import type { PendingActionRepository } from "@/repositories/pending-action-repository";
import type { TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import { ConfirmationService, createConfirmationService } from "./confirmation-service";
import { ConversationService, createConversationService } from "./conversation-service";
import { createExecutionTraceService, ExecutionTraceService } from "./execution-trace-service";
import type { ServiceClock } from "./service-context";
import { createTaskService, TaskService } from "./task-service";

export interface InMemoryServicesRuntimeOptions {
  readonly env: Pick<
    AppEnv,
    "agentMaxSteps" | "conversationMaxMessages" | "confirmationExpiryMinutes"
  >;
  readonly clock?: ServiceClock;
  readonly logger?: Logger;
}

export interface InMemoryServicesRuntime {
  readonly store: InMemoryStore;
  readonly unitOfWork: UnitOfWork;
  readonly taskRepository: TaskRepository;
  readonly conversationRepository: ConversationRepository;
  readonly pendingActionRepository: PendingActionRepository;
  readonly agentRunRepository: AgentRunRepository;
  readonly taskService: TaskService;
  readonly conversationService: ConversationService;
  readonly confirmationService: ConfirmationService;
  readonly executionTraceService: ExecutionTraceService;
  readonly clock: ServiceClock;
}

/**
 * Composes WP-1B in-memory repositories & UnitOfWork with WP-1C/WP-1D shared application services.
 */
export function createInMemoryServicesRuntime(
  options: InMemoryServicesRuntimeOptions,
): InMemoryServicesRuntime {
  const clock: ServiceClock = options.clock ?? {
    nowIso: () => new Date().toISOString(),
  };

  const store = new InMemoryStore({
    now: () => clock.nowIso(),
  });
  const unitOfWork = new InMemoryUnitOfWork(store);

  const taskRepository = new InMemoryTaskRepository(store);
  const conversationRepository = new InMemoryConversationRepository(store);
  const pendingActionRepository = new InMemoryPendingActionRepository(store);
  const agentRunRepository = new InMemoryAgentRunRepository(store);

  const taskService = createTaskService({
    taskRepository,
    unitOfWork,
    clock,
    logger: options.logger,
  });

  const conversationService = createConversationService({
    conversationRepository,
    unitOfWork,
    clock,
    maxHistoryMessages: options.env.conversationMaxMessages,
    logger: options.logger,
  });

  const confirmationService = createConfirmationService({
    pendingActionRepository,
    taskRepository,
    conversationRepository,
    unitOfWork,
    clock,
    expiryMinutes: options.env.confirmationExpiryMinutes,
    logger: options.logger,
  });

  const executionTraceService = createExecutionTraceService({
    agentRunRepository,
    unitOfWork,
    clock,
    maxSteps: options.env.agentMaxSteps,
    logger: options.logger,
  });

  return {
    store,
    unitOfWork,
    taskRepository,
    conversationRepository,
    pendingActionRepository,
    agentRunRepository,
    taskService,
    conversationService,
    confirmationService,
    executionTraceService,
    clock,
  };
}
