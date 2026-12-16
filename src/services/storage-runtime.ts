import { resolveRuntimeDatabaseConfig, type AppEnv, type StorageMode } from "@/infrastructure/env";
import type { Logger } from "@/infrastructure/logger";
import type { AgentRunRepository } from "@/repositories/agent-run-repository";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import {
  createDrizzleRepositories,
  createPostgresClient,
  type PostgresClientHandle,
} from "@/repositories/drizzle";
import type { PendingActionRepository } from "@/repositories/pending-action-repository";
import type { TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import { ConfirmationService, createConfirmationService } from "./confirmation-service";
import { ConversationService, createConversationService } from "./conversation-service";
import { createExecutionTraceService, ExecutionTraceService } from "./execution-trace-service";
import { createInMemoryServicesRuntime } from "./in-memory-runtime";
import type { ServiceClock } from "./service-context";
import { createTaskService, TaskService } from "./task-service";

export interface ServicesRuntime {
  readonly storageMode: StorageMode;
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
  readonly postgresClient?: PostgresClientHandle;
  close(): Promise<void>;
}

export interface CreateServicesRuntimeOptions {
  readonly env: AppEnv;
  readonly clock?: ServiceClock;
  readonly logger?: Logger;
  readonly postgresClient?: PostgresClientHandle;
}

/**
 * Deterministic storage-mode runtime selector preserving Phase 1 in-memory defaults while activating
 * Drizzle PostgreSQL persistence when STORAGE_MODE === 'postgres' (WP-2E).
 */
export function createServicesRuntime(options: CreateServicesRuntimeOptions): ServicesRuntime {
  const { env } = options;

  if (env.storageMode === "memory") {
    const inMemory = createInMemoryServicesRuntime({
      env,
      clock: options.clock,
      logger: options.logger,
    });
    return {
      ...inMemory,
      storageMode: "memory",
      close: async () => undefined,
    };
  }

  const clock: ServiceClock = options.clock ?? {
    nowIso: () => new Date().toISOString(),
  };

  const ownsClient = options.postgresClient === undefined;
  const pgClient =
    options.postgresClient ??
    createPostgresClient({
      config: resolveRuntimeDatabaseConfig(env),
      logger: options.logger,
    });

  const bundle = createDrizzleRepositories(pgClient);

  const taskService = createTaskService({
    taskRepository: bundle.taskRepository,
    unitOfWork: bundle.unitOfWork,
    clock,
    logger: options.logger,
  });

  const conversationService = createConversationService({
    conversationRepository: bundle.conversationRepository,
    unitOfWork: bundle.unitOfWork,
    clock,
    maxHistoryMessages: env.conversationMaxMessages,
    logger: options.logger,
  });

  const confirmationService = createConfirmationService({
    pendingActionRepository: bundle.pendingActionRepository,
    taskRepository: bundle.taskRepository,
    conversationRepository: bundle.conversationRepository,
    unitOfWork: bundle.unitOfWork,
    clock,
    expiryMinutes: env.confirmationExpiryMinutes,
    logger: options.logger,
  });

  const executionTraceService = createExecutionTraceService({
    agentRunRepository: bundle.agentRunRepository,
    unitOfWork: bundle.unitOfWork,
    clock,
    maxSteps: env.agentMaxSteps,
    logger: options.logger,
  });

  return {
    storageMode: "postgres",
    unitOfWork: bundle.unitOfWork,
    taskRepository: bundle.taskRepository,
    conversationRepository: bundle.conversationRepository,
    pendingActionRepository: bundle.pendingActionRepository,
    agentRunRepository: bundle.agentRunRepository,
    taskService,
    conversationService,
    confirmationService,
    executionTraceService,
    clock,
    postgresClient: pgClient,
    close: async () => {
      if (ownsClient) {
        await pgClient.close();
      }
    },
  };
}
