import {
  asConversationId,
  asPendingActionId,
  asTaskId,
  DomainInvariantError,
  type ConversationId,
  type PendingActionId,
  type TaskId,
} from "@/domain/ids";
import {
  DEFAULT_CONFIRMATION_EXPIRY_MINUTES,
  type PendingAction,
  type PendingActionType,
} from "@/domain/pending-action";
import type { Task } from "@/domain/task";
import { ConflictError, NotFoundError, ValidationError } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import type { PendingActionRepository } from "@/repositories/pending-action-repository";
import type { TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import { createConfirmationInputSchema } from "@/validation/confirmation";
import {
  assertValidServiceContext,
  parseServiceInput,
  type ServiceClock,
  type ServiceContext,
} from "./service-context";

export interface ConfirmationServiceDependencies {
  readonly pendingActionRepository: PendingActionRepository;
  readonly taskRepository: TaskRepository;
  readonly conversationRepository?: ConversationRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
  readonly expiryMinutes?: number;
  readonly logger?: Logger;
}

export interface CreateConfirmationServiceInput {
  readonly actionType: PendingActionType;
  readonly resourceId: TaskId;
  readonly conversationId?: ConversationId | null;
  readonly summary?: string;
  readonly payload?: Record<string, unknown>;
  readonly expiryMinutes?: number;
}

export interface ConfirmationExecutionResult {
  readonly status: "CONFIRMED";
  readonly action: PendingAction;
  readonly task: Task | null;
}

export interface CancelConfirmationResult {
  readonly status: "CANCELLED";
  readonly action: PendingAction;
}

function parsePendingActionId(rawId: PendingActionId): PendingActionId {
  try {
    return asPendingActionId(rawId);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

function buildDefaultSummary(actionType: PendingActionType, task: Task): string {
  if (actionType === "TASK_PURGE") {
    return `Permanently purge task "${task.title}" from Trash`;
  }
  return `Move task "${task.title}" to Trash`;
}

function extractBoundExpectedVersion(action: PendingAction): number {
  const version = action.payload.expectedVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new ConflictError("Pending action is missing valid expectedVersion binding.");
  }
  return version;
}

/**
 * Shared application service governing single-use confirmation lifecycle, expectedVersion binding,
 * persisted expiration (C-2), and atomic confirmation + destructive mutation rollback/retry (C-7).
 */
export class ConfirmationService {
  private readonly pendingActionRepository: PendingActionRepository;
  private readonly taskRepository: TaskRepository;
  private readonly conversationRepository: ConversationRepository | undefined;
  private readonly unitOfWork: UnitOfWork;
  private readonly clock: ServiceClock;
  private readonly expiryMinutes: number;
  private readonly logger: Logger | undefined;

  constructor(deps: ConfirmationServiceDependencies) {
    const expiryMinutes = deps.expiryMinutes ?? DEFAULT_CONFIRMATION_EXPIRY_MINUTES;
    if (!Number.isFinite(expiryMinutes) || expiryMinutes <= 0 || expiryMinutes > 1440) {
      throw new ValidationError("expiryMinutes must be greater than 0 and at most 1440.");
    }
    this.pendingActionRepository = deps.pendingActionRepository;
    this.taskRepository = deps.taskRepository;
    this.conversationRepository = deps.conversationRepository;
    this.unitOfWork = deps.unitOfWork;
    this.clock = deps.clock;
    this.expiryMinutes = expiryMinutes;
    this.logger = deps.logger;
  }

  async createPendingAction(
    ctx: ServiceContext,
    input: CreateConfirmationServiceInput,
  ): Promise<PendingAction> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      createConfirmationInputSchema,
      input,
      "Invalid pending confirmation creation payload.",
    );
    const targetTaskId = asTaskId(parsed.resourceId);
    const conversationId =
      parsed.conversationId === undefined || parsed.conversationId === null
        ? null
        : asConversationId(parsed.conversationId);
    const nowIso = this.clock.nowIso();
    const ttlMinutes = parsed.expiryMinutes ?? this.expiryMinutes;

    const action = await this.unitOfWork.runInTransaction(async () => {
      const targetTask = await this.taskRepository.findById(ownerId, targetTaskId, {
        includeDeleted: true,
      });
      if (targetTask === null) {
        throw new NotFoundError("Target task was not found.");
      }

      if (parsed.actionType === "TASK_DELETE" && targetTask.deletedAt !== null) {
        throw new ConflictError(
          "Cannot create TASK_DELETE confirmation for a task already in Trash.",
        );
      }
      if (parsed.actionType === "TASK_PURGE" && targetTask.deletedAt === null) {
        throw new ConflictError(
          "Cannot create TASK_PURGE confirmation for an active task; move it to Trash first.",
        );
      }

      if (conversationId !== null && this.conversationRepository !== undefined) {
        const conversation = await this.conversationRepository.findConversationById(
          ownerId,
          conversationId,
        );
        if (conversation === null) {
          throw new NotFoundError("Conversation was not found.");
        }
      }

      const boundPayload: Record<string, unknown> = {
        ...(parsed.payload ?? {}),
        taskId: targetTask.id,
        actionType: parsed.actionType,
        expectedVersion: targetTask.version,
      };

      return this.pendingActionRepository.create(ownerId, {
        conversationId,
        actionType: parsed.actionType,
        resourceType: "task",
        resourceId: targetTask.id,
        summary: parsed.summary ?? buildDefaultSummary(parsed.actionType, targetTask),
        payload: boundPayload,
        nowIso,
        expiryMinutes: ttlMinutes,
      });
    });

    this.logger?.info("confirmation.created", {
      ownerId,
      actionId: action.id,
      actionType: action.actionType,
      resourceId: action.resourceId,
    });
    return action;
  }

  async getById(ctx: ServiceContext, actionId: PendingActionId): Promise<PendingAction> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validActionId = parsePendingActionId(actionId);
    const action = await this.pendingActionRepository.findById(ownerId, validActionId);
    if (action === null) {
      throw new NotFoundError("Pending action was not found.");
    }
    return action;
  }

  /**
   * Atomically consumes a PENDING confirmation, verifies target preconditions & expectedVersion binding,
   * and executes the protected mutation (rolling back CONFIRMED -> PENDING on mutation failure, C-7),
   * while committing EXPIRED persistently before throwing ConflictError when overdue (C-2).
   */
  async confirm(
    ctx: ServiceContext,
    actionId: PendingActionId,
  ): Promise<ConfirmationExecutionResult> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validActionId = parsePendingActionId(actionId);
    const nowIso = this.clock.nowIso();

    const txOutcome = await this.unitOfWork.runInTransaction(async () => {
      const consumeResult = await this.pendingActionRepository.consumeAndConfirm(
        ownerId,
        validActionId,
        nowIso,
      );

      if (consumeResult.outcome !== "confirmed") {
        // Return normally so EXPIRED persists cleanly in C-2 before throwing outside tx
        return consumeResult;
      }

      const action = consumeResult.action;
      const expectedVersion = extractBoundExpectedVersion(action);

      const currentTask = await this.taskRepository.findById(ownerId, action.resourceId, {
        includeDeleted: true,
      });
      if (currentTask === null) {
        throw new NotFoundError("Target task no longer exists.");
      }

      if (action.actionType === "TASK_DELETE") {
        if (currentTask.deletedAt !== null) {
          throw new ConflictError("Target task is already in Trash.");
        }
        if (currentTask.version !== expectedVersion) {
          throw new ConflictError(
            `Stale confirmation: task version changed from ${expectedVersion} to ${currentTask.version}.`,
          );
        }
        const deleted = await this.taskRepository.softDelete(ownerId, action.resourceId, nowIso);
        if (deleted === null) {
          throw new NotFoundError("Target task no longer exists.");
        }
        return { outcome: "confirmed" as const, action, task: deleted };
      }

      if (action.actionType === "TASK_PURGE") {
        if (currentTask.deletedAt === null) {
          throw new ConflictError("Target task is no longer in Trash.");
        }
        if (currentTask.version !== expectedVersion) {
          throw new ConflictError(
            `Stale confirmation: task version changed from ${expectedVersion} to ${currentTask.version}.`,
          );
        }
        const purged = await this.taskRepository.purge(ownerId, action.resourceId, {
          confirmedActionId: action.id,
        });
        if (!purged) {
          throw new NotFoundError("Target task no longer exists.");
        }
        return { outcome: "confirmed" as const, action, task: null };
      }

      throw new ConflictError(`Unsupported pending action type: ${String(action.actionType)}.`);
    });

    if (txOutcome.outcome === "expired") {
      throw new ConflictError("Pending action has expired.");
    }
    if (txOutcome.outcome === "already_resolved") {
      throw new ConflictError("Pending action has already been resolved.");
    }
    if (txOutcome.outcome === "not_found") {
      throw new NotFoundError("Pending action was not found.");
    }

    this.logger?.info("confirmation.confirmed", {
      ownerId,
      actionId: txOutcome.action.id,
      actionType: txOutcome.action.actionType,
      resourceId: txOutcome.action.resourceId,
    });

    return {
      status: "CONFIRMED",
      action: txOutcome.action,
      task: txOutcome.task,
    };
  }

  /**
   * Cancels a PENDING confirmation or persists EXPIRED before throwing ConflictError if overdue (C-2).
   */
  async cancel(ctx: ServiceContext, actionId: PendingActionId): Promise<CancelConfirmationResult> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validActionId = parsePendingActionId(actionId);
    const nowIso = this.clock.nowIso();

    const txOutcome = await this.unitOfWork.runInTransaction(async () =>
      this.pendingActionRepository.cancel(ownerId, validActionId, nowIso),
    );

    if (txOutcome.outcome === "expired") {
      throw new ConflictError("Pending action has expired.");
    }
    if (txOutcome.outcome === "already_resolved") {
      throw new ConflictError("Pending action has already been resolved.");
    }
    if (txOutcome.outcome === "not_found") {
      throw new NotFoundError("Pending action was not found.");
    }

    this.logger?.info("confirmation.cancelled", {
      ownerId,
      actionId: txOutcome.action.id,
    });
    return {
      status: "CANCELLED",
      action: txOutcome.action,
    };
  }

  async expire(ctx: ServiceContext, actionId: PendingActionId): Promise<PendingAction> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validActionId = parsePendingActionId(actionId);
    const nowIso = this.clock.nowIso();

    const expired = await this.unitOfWork.runInTransaction(async () => {
      const existing = await this.pendingActionRepository.findById(ownerId, validActionId);
      if (existing === null) {
        throw new NotFoundError("Pending action was not found.");
      }
      if (existing.status === "CONFIRMED" || existing.status === "CANCELLED") {
        throw new ConflictError(
          `Pending action is already resolved with status ${existing.status}.`,
        );
      }
      if (existing.status === "EXPIRED") {
        return existing;
      }
      const updated = await this.pendingActionRepository.markExpired(
        ownerId,
        validActionId,
        nowIso,
      );
      if (updated === null) {
        throw new NotFoundError("Pending action was not found.");
      }
      return updated;
    });

    this.logger?.info("confirmation.expired", { ownerId, actionId: expired.id });
    return expired;
  }
}

export function createConfirmationService(
  deps: ConfirmationServiceDependencies,
): ConfirmationService {
  return new ConfirmationService(deps);
}
