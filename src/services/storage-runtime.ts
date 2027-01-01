import { resolveRuntimeDatabaseConfig, type AppEnv, type StorageMode } from "@/infrastructure/env";
import { ModelUnavailableError } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import type { AgentRunRepository } from "@/repositories/agent-run-repository";
import type { AuthRepository } from "@/repositories/auth-repository";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import {
  createDrizzleRepositories,
  createPostgresClient,
  MIN_POSTGRES_VERSION_NUM,
  type DrizzleUnitOfWorkHooks,
  type PostgresClientHandle,
} from "@/repositories/drizzle";
import { DrizzleAuthRepository } from "@/repositories/drizzle/drizzle-auth-repository";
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
import { createInMemoryServicesRuntime } from "./in-memory-runtime";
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

export interface StorageReadinessResult {
  readonly ok: boolean;
  readonly mode: "phase-1" | "phase-2-db";
  readonly checks: Readonly<Record<string, string>>;
}

export interface ServicesRuntime {
  readonly storageMode: StorageMode;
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
  readonly postgresClient?: PostgresClientHandle;
  checkReadiness(): Promise<StorageReadinessResult>;
  close(): Promise<void>;
}

export interface CreateServicesRuntimeOptions {
  readonly env: AppEnv;
  readonly clock?: ServiceClock;
  readonly logger?: Logger;
  readonly postgresClient?: PostgresClientHandle;
  readonly unitOfWorkHooks?: DrizzleUnitOfWorkHooks;
}

/**
 * Constructs the PostgreSQL-backed services runtime powered by DrizzleUnitOfWork and
 * persistent Drizzle repositories (WP-2F), with bounded SELECT 1 + role readiness probing.
 */
export function createPostgresServicesRuntime(
  options: CreateServicesRuntimeOptions,
): ServicesRuntime {
  const { env } = options;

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

  const bundle = createDrizzleRepositories(pgClient, options.unitOfWorkHooks);
  const authRepository = new DrizzleAuthRepository(pgClient);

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

  const authService = createAuthService({
    authRepository,
    clock,
    sessionTtlDays: env.authSessionTtlDays,
  });

  const listService = createListService(bundle.listRepository, bundle.unitOfWork, clock);
  const tagService = createTagService(bundle.tagRepository, bundle.unitOfWork, clock);
  const stickyNoteService = createStickyNoteService(
    bundle.stickyNoteRepository,
    bundle.unitOfWork,
    clock,
  );

  return {
    storageMode: "postgres",
    unitOfWork: bundle.unitOfWork,
    taskRepository: bundle.taskRepository,
    conversationRepository: bundle.conversationRepository,
    pendingActionRepository: bundle.pendingActionRepository,
    agentRunRepository: bundle.agentRunRepository,
    authRepository,
    listRepository: bundle.listRepository,
    tagRepository: bundle.tagRepository,
    stickyNoteRepository: bundle.stickyNoteRepository,
    taskService,
    conversationService,
    confirmationService,
    executionTraceService,
    authService,
    listService,
    tagService,
    stickyNoteService,
    clock,
    postgresClient: pgClient,
    async checkReadiness(): Promise<StorageReadinessResult> {
      try {
        const health = await pgClient.checkHealth();
        if (!health.ok || health.serverVersionNum < MIN_POSTGRES_VERSION_NUM) {
          throw new ModelUnavailableError("PostgreSQL server version or health check failed.");
        }
        const roleVerified = await bundle.unitOfWork.verifyRuntimeRole();
        return {
          ok: true,
          mode: "phase-2-db",
          checks: {
            database: "ok",
            databaseRole: roleVerified ? "app_runtime_verified" : "runtime_pool_verified",
          },
        };
      } catch (err) {
        options.logger?.error("postgres.readiness_failed", {
          errorName: err instanceof Error ? err.name : "UnknownError",
        });
        throw new ModelUnavailableError("PostgreSQL database readiness check failed.");
      }
    },
    close: async () => {
      if (ownsClient) {
        await pgClient.close();
      }
    },
  };
}

/**
 * Deterministic storage-mode runtime selector preserving Phase 1 in-memory defaults while activating
 * Drizzle PostgreSQL persistence when STORAGE_MODE === 'postgres' (WP-2E / WP-2F).
 */
export function createServicesRuntime(options: CreateServicesRuntimeOptions): ServicesRuntime {
  if (options.env.storageMode === "memory") {
    const inMemory = createInMemoryServicesRuntime({
      env: options.env,
      clock: options.clock,
      logger: options.logger,
    });
    return {
      ...inMemory,
      storageMode: "memory",
      checkReadiness: async () => ({
        ok: true,
        mode: "phase-1",
        checks: {
          inMemoryRuntime: "ok",
        },
      }),
      close: async () => undefined,
    };
  }

  return createPostgresServicesRuntime(options);
}
