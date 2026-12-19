import type { AgentRunRepository } from "../agent-run-repository";
import type { ConversationRepository } from "../conversation-repository";
import type {
  ListRepository,
  StickyNoteRepository,
  TagRepository,
} from "../organization-repository";
import type { PendingActionRepository } from "../pending-action-repository";
import type { TaskRepository } from "../task-repository";
import type { PostgresClientHandle } from "./client";
import { DrizzleAgentRunRepository } from "./drizzle-agent-run-repository";
import { DrizzleConversationRepository } from "./drizzle-conversation-repository";
import {
  DrizzleListRepository,
  DrizzleStickyNoteRepository,
  DrizzleTagRepository,
} from "./drizzle-organization-repositories";
import { DrizzlePendingActionRepository } from "./drizzle-pending-action-repository";
import { DrizzleTaskRepository } from "./drizzle-task-repository";
import type { DrizzleUnitOfWork, DrizzleUnitOfWorkHooks } from "./drizzle-unit-of-work";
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
export {
  DrizzleListRepository,
  DrizzleStickyNoteRepository,
  DrizzleTagRepository,
} from "./drizzle-organization-repositories";
export { DrizzlePendingActionRepository } from "./drizzle-pending-action-repository";
export { DrizzleTaskRepository } from "./drizzle-task-repository";
export {
  DrizzleUnitOfWork,
  type DrizzleUnitOfWorkHooks,
  type FrameState,
  type PgTransactionFrame,
  type RootTxState,
} from "./drizzle-unit-of-work";
export {
  isPostgresConnectionError,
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
  readonly unitOfWork: DrizzleUnitOfWork;
  readonly taskRepository: TaskRepository;
  readonly conversationRepository: ConversationRepository;
  readonly pendingActionRepository: PendingActionRepository;
  readonly agentRunRepository: AgentRunRepository;
  readonly listRepository: ListRepository;
  readonly tagRepository: TagRepository;
  readonly stickyNoteRepository: StickyNoteRepository;
}

/**
 * Instantiates persistent Drizzle repositories sharing a single DrizzleUnitOfWork & owner-scoped RLS executor.
 */
export function createDrizzleRepositories(
  client: PostgresClientHandle,
  hooks?: DrizzleUnitOfWorkHooks,
): PostgresRepositoryBundle {
  const scope = new PostgresOwnerScope(client, hooks);
  return {
    scope,
    unitOfWork: scope.unitOfWork,
    taskRepository: new DrizzleTaskRepository(scope),
    conversationRepository: new DrizzleConversationRepository(scope),
    pendingActionRepository: new DrizzlePendingActionRepository(scope),
    agentRunRepository: new DrizzleAgentRunRepository(scope),
    listRepository: new DrizzleListRepository(scope),
    tagRepository: new DrizzleTagRepository(scope),
    stickyNoteRepository: new DrizzleStickyNoteRepository(scope),
  };
}
