import type { AgentRunRepository } from "../agent-run-repository";
import type { ConversationRepository } from "../conversation-repository";
import type { PendingActionRepository } from "../pending-action-repository";
import type { TaskRepository } from "../task-repository";
import type { UnitOfWork } from "../unit-of-work";
import type { PostgresClientHandle } from "./client";
import { DrizzleAgentRunRepository } from "./drizzle-agent-run-repository";
import { DrizzleConversationRepository } from "./drizzle-conversation-repository";
import { DrizzlePendingActionRepository } from "./drizzle-pending-action-repository";
import { DrizzleTaskRepository } from "./drizzle-task-repository";
import { PostgresOwnerScope } from "./pg-scope";

export { createPostgresClient, createPostgresPoolConfig, MIN_POSTGRES_VERSION_NUM } from "./client";
export type {
  CreatePostgresClientOptions,
  DatabaseHealthResult,
  PostgresClientHandle,
  PostgresPoolClientLike,
  PostgresPoolLike,
} from "./client";
export { DrizzleAgentRunRepository } from "./drizzle-agent-run-repository";
export { DrizzleConversationRepository } from "./drizzle-conversation-repository";
export { DrizzlePendingActionRepository } from "./drizzle-pending-action-repository";
export { DrizzleTaskRepository } from "./drizzle-task-repository";
export {
  isValidUuid,
  mapDomainErrorToAppError,
  mapPostgresErrorToAppError,
  PostgresOwnerScope,
  redactTraceRecord,
  toNullableUtcIso,
  toUtcIso,
} from "./pg-scope";
export * from "./schema";

export interface PostgresRepositoryBundle {
  readonly scope: PostgresOwnerScope;
  readonly unitOfWork: UnitOfWork;
  readonly taskRepository: TaskRepository;
  readonly conversationRepository: ConversationRepository;
  readonly pendingActionRepository: PendingActionRepository;
  readonly agentRunRepository: AgentRunRepository;
}

/**
 * Instantiates all WP-2E persistent Drizzle repositories sharing a single owner-scoped RLS executor.
 */
export function createDrizzleRepositories(client: PostgresClientHandle): PostgresRepositoryBundle {
  const scope = new PostgresOwnerScope(client);
  return {
    scope,
    unitOfWork: {
      runInTransaction: <T>(work: () => Promise<T>) => scope.runTransaction(work),
    },
    taskRepository: new DrizzleTaskRepository(scope),
    conversationRepository: new DrizzleConversationRepository(scope),
    pendingActionRepository: new DrizzlePendingActionRepository(scope),
    agentRunRepository: new DrizzleAgentRunRepository(scope),
  };
}
