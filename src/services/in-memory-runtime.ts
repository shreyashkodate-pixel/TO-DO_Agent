import type { AppEnv } from "@/infrastructure/env";
import type { Logger } from "@/infrastructure/logger";
import type { AgentRunRepository } from "@/repositories/agent-run-repository";
import type { AuthRepository } from "@/repositories/auth-repository";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import { InMemoryAgentRunRepository } from "@/repositories/in-memory/in-memory-agent-run-repository";
import { InMemoryAuthRepository } from "@/repositories/in-memory/in-memory-auth-repository";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import {
  InMemoryListRepository,
  InMemoryStickyNoteRepository,
  InMemoryTagRepository,
} from "@/repositories/in-memory/in-memory-organization-repositories";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import type {
  ListRepository,
  StickyNoteRepository,
  TagRepository,
} from "@/repositories/organization-repository";
import type { PendingActionRepository } from "@/repositories/pending-action-repository";
import type { TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import { AuthService, createAuthService } from "./auth-service";
import { ConfirmationService, createConfirmationService } from "./confirmation-service";
import { ConversationService, createConversationService } from "./conversation-service";
import { createExecutionTraceService, ExecutionTraceService } from "./execution-trace-service";
import {
  createListService,
  createStickyNoteService,
  createTagService,
  ListService,
  StickyNoteService,
  TagService,
} from "./organization-service";
import type { ServiceClock } from "./service-context";
import { createTaskService, TaskService } from "./task-service";

export interface InMemoryServicesRuntimeOptions {
  readonly env: Pick<
    AppEnv,
    "agentMaxSteps" | "conversationMaxMessages" | "confirmationExpiryMinutes"
  > & { readonly authSessionTtlDays?: number };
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
  readonly authRepository: AuthRepository;
  readonly listRepository: ListRepository;
  readonly tagRepository: TagRepository;
  readonly stickyNoteRepository: StickyNoteRepository;
  readonly taskService: TaskService;
  readonly conversationService: ConversationService;
  readonly confirmationService: ConfirmationService;
  readonly executionTraceService: ExecutionTraceService;
  readonly authService: AuthService;
  readonly listService: ListService;
  readonly tagService: TagService;
  readonly stickyNoteService: StickyNoteService;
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
  const authRepository = new InMemoryAuthRepository();
  const listRepository = new InMemoryListRepository(store);
  const tagRepository = new InMemoryTagRepository(store);
  const stickyNoteRepository = new InMemoryStickyNoteRepository(store);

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

  const authService = createAuthService({
    authRepository,
    clock,
    sessionTtlDays: options.env.authSessionTtlDays ?? 14,
  });

  const listService = createListService(listRepository, unitOfWork, clock);
  const tagService = createTagService(tagRepository, unitOfWork, clock);
  const stickyNoteService = createStickyNoteService(stickyNoteRepository, unitOfWork, clock);

  return {
    store,
    unitOfWork,
    taskRepository,
    conversationRepository,
    pendingActionRepository,
    agentRunRepository,
    authRepository,
    listRepository,
    tagRepository,
    stickyNoteRepository,
    taskService,
    conversationService,
    confirmationService,
    executionTraceService,
    authService,
    listService,
    tagService,
    stickyNoteService,
    clock,
  };
}
