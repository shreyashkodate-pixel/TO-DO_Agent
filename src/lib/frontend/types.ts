export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_VIEW_FILTERS = [
  "inbox",
  "today",
  "upcoming",
  "all",
  "completed",
  "trash",
] as const;
export type TaskViewFilter = (typeof TASK_VIEW_FILTERS)[number];

export const TASK_SORT_FIELDS = ["createdAt", "updatedAt", "dueAt", "priority", "title"] as const;
export type TaskSortField = (typeof TASK_SORT_FIELDS)[number];

export type SortOrder = "asc" | "desc";

export interface TaskDto {
  readonly id: string;
  readonly ownerId: string;
  readonly parentTaskId: string | null;
  readonly projectId: string | null;
  readonly title: string;
  readonly description: string | null;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly dueAt: string | null;
  readonly scheduledStartAt: string | null;
  readonly scheduledEndAt: string | null;
  readonly completedAt: string | null;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface CreateTaskPayload {
  readonly title: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly parentTaskId?: string | null;
  readonly projectId?: string | null;
  readonly dueAt?: string | null;
  readonly dueAtExpression?: string;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
}

export interface PatchTaskPayload {
  readonly title?: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly parentTaskId?: string | null;
  readonly projectId?: string | null;
  readonly dueAt?: string | null;
  readonly dueAtExpression?: string;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
  readonly expectedVersion?: number;
}

export interface TaskListQueryParams {
  readonly view?: TaskViewFilter;
  readonly status?: TaskStatus;
  readonly excludeCompleted?: boolean;
  readonly priority?: TaskPriority;
  readonly search?: string;
  readonly dueBefore?: string;
  readonly dueAfter?: string;
  readonly parentTaskId?: string | null;
  readonly projectId?: string | null;
  readonly tagId?: string;
  readonly sortBy?: TaskSortField;
  readonly sortOrder?: SortOrder;
  readonly cursor?: string;
  readonly limit?: number;
}

export type PastelColorTokenDto = "coral" | "cyan" | "yellow" | "peach" | "lavender" | "green";

export interface TaskCountsSummaryDto {
  readonly today: number;
  readonly upcoming: number;
  readonly inbox: number;
  readonly tasks: number;
  readonly completed: number;
  readonly trash: number;
  readonly byList: Readonly<Record<string, number>>;
}

export interface ListDto {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly color: PastelColorTokenDto;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TagDto {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly color: PastelColorTokenDto;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StickyNoteDto {
  readonly id: string;
  readonly ownerId: string;
  readonly title: string;
  readonly content: string;
  readonly color: PastelColorTokenDto;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PaginationMeta {
  readonly nextCursor: string | null;
  readonly totalCount: number;
  readonly limit: number;
}

export interface ResponseMetaDto {
  readonly timestamp: string;
  readonly requestId?: string;
  readonly pagination?: PaginationMeta;
  readonly [key: string]: unknown;
}

export interface ApiSuccessEnvelope<T> {
  readonly data: T;
  readonly meta: ResponseMetaDto;
}

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "CONFIRMATION_REQUIRED"
  | "RATE_LIMITED"
  | "MODEL_UNAVAILABLE"
  | "TOOL_FAILED"
  | "INTERNAL"
  | "NETWORK_ERROR";

export interface ApiErrorEnvelope {
  readonly error: {
    readonly code: ApiErrorCode | string;
    readonly message: string;
    readonly details?: unknown;
  };
}

export type PendingActionStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED";
export type PendingActionType = "TASK_DELETE" | "TASK_PURGE";

export interface PendingActionDto {
  readonly id: string;
  readonly ownerId: string;
  readonly conversationId: string | null;
  readonly actionType: PendingActionType;
  readonly resourceType: "task";
  readonly resourceId: string;
  readonly summary: string;
  readonly payload: Record<string, unknown>;
  readonly status: PendingActionStatus;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly resolvedAt: string | null;
}

export interface PurgeInitiatedDto {
  readonly status: "confirmation_required";
  readonly confirmationId: string;
  readonly action: PendingActionDto;
}

export type ConfirmationOutcomeDto =
  | {
      readonly outcome: "confirmed";
      readonly action: PendingActionDto;
      readonly resourceDeleted: boolean;
      readonly resourceId: string;
    }
  | {
      readonly outcome: "cancelled";
      readonly action: PendingActionDto;
    }
  | {
      readonly outcome: "expired";
      readonly action: PendingActionDto;
    };

export interface ConversationDto {
  readonly id: string;
  readonly ownerId: string;
  readonly title: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type MessagePartDto =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "tool-call";
      readonly toolCallId: string;
      readonly toolName: string;
      readonly args: Record<string, unknown>;
    }
  | {
      readonly type: "tool-result";
      readonly toolCallId: string;
      readonly toolName: string;
      readonly ok: boolean;
      readonly result: unknown;
    }
  | {
      readonly type: "agent-event";
      readonly eventType: string;
      readonly agentId: string;
      readonly summary?: string;
    };

export interface MessageDto {
  readonly id: string;
  readonly conversationId: string;
  readonly ownerId: string;
  readonly role: "user" | "assistant" | "system" | "tool";
  readonly parts: readonly MessagePartDto[];
  readonly partsSchemaVersion: number;
  readonly clientRequestId: string | null;
  readonly createdAt: string;
}

export interface ConversationDetailDto {
  readonly conversation: ConversationDto;
  readonly messages: readonly MessageDto[];
}

export interface HealthDto {
  readonly status: "ok";
  readonly service: string;
  readonly aiMode: string;
  readonly storageMode: string;
  readonly timestamp: string;
}

export interface ReadyDto {
  readonly status: "ready";
  readonly service: string;
  readonly mode: string;
  readonly checks: Record<string, string>;
}

export interface AgentActivityEventDataDto {
  readonly schemaVersion: 1;
  readonly eventType: "agent.started" | "agent.progress" | "agent.completed";
  readonly runId: string;
  readonly sequence: number;
  readonly timestamp: string;
  readonly agentId: string;
  readonly agentVersion: string;
  readonly stepIndex: number;
  readonly summary: string;
}

export interface ToolLifecycleEventDataDto {
  readonly schemaVersion: 1;
  readonly eventType: "tool.started" | "tool.completed" | "tool.failed";
  readonly runId: string;
  readonly sequence: number;
  readonly timestamp: string;
  readonly agentId: string;
  readonly toolId: string;
  readonly toolVersion: number;
  readonly stepIndex: number;
  readonly ok?: boolean;
  readonly errorCode?: string;
  readonly durationMs?: number;
  readonly summary: string;
}
