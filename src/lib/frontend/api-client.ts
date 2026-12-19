import type {
  ApiErrorCode,
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  ConfirmationOutcomeDto,
  ConversationDetailDto,
  ConversationDto,
  CreateTaskPayload,
  HealthDto,
  ListDto,
  PaginationMeta,
  PastelColorTokenDto,
  PatchTaskPayload,
  PendingActionDto,
  PurgeInitiatedDto,
  ReadyDto,
  StickyNoteDto,
  TagDto,
  TaskCountsSummaryDto,
  TaskDto,
  TaskListQueryParams,
} from "./types";

const DEV_SYNTHETIC_OWNER_HEADER = "x-dev-synthetic-owner-id";
const DEV_SYNTHETIC_OWNER_STORAGE_KEY = "karya.devSyntheticOwnerId";
const DEFAULT_LOCAL_DEV_OWNER_ID = "karya-local-dev";
const OWNER_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Normalized frontend error thrown by apiFetch for HTTP, validation, conflict (409), and network failures.
 */
export class ApiClientError extends Error {
  readonly code: ApiErrorCode | string;
  readonly statusCode: number;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(options: {
    readonly code: ApiErrorCode | string;
    readonly statusCode: number;
    readonly message: string;
    readonly details?: unknown;
    readonly requestId?: string;
  }) {
    super(options.message);
    this.name = "ApiClientError";
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.details = options.details;
    this.requestId = options.requestId;
  }

  get isConflict(): boolean {
    return this.statusCode === 409 || this.code === "CONFLICT";
  }

  get isUnauthorized(): boolean {
    return this.statusCode === 401 || this.code === "UNAUTHORIZED";
  }
}

export function resolveClientTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return resolved && resolved.trim().length > 0 ? resolved : "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Resolves optional synthetic identity header strictly in local development (`NODE_ENV === "development"`).
 * Never emits synthetic identity headers in staging, preview, or production (EXEC-02).
 */
export function resolveLocalDevSyntheticHeaders(options?: {
  readonly nodeEnv?: string;
  readonly vercelEnv?: string;
  readonly explicitOptIn?: boolean;
  readonly ownerId?: string | null;
}): Record<string, string> {
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  const vercelEnv = options?.vercelEnv ?? process.env.NEXT_PUBLIC_VERCEL_ENV;

  if (nodeEnv !== "development") {
    return {};
  }
  if (vercelEnv !== undefined && vercelEnv !== "" && vercelEnv !== "development") {
    return {};
  }

  const optInEnabled =
    options?.explicitOptIn ?? process.env.NEXT_PUBLIC_ENABLE_DEV_SYNTHETIC_HEADER === "true";
  if (!optInEnabled) {
    return {};
  }

  if (options?.ownerId !== undefined && options.ownerId !== null) {
    const explicit = options.ownerId.trim();
    if (!OWNER_ID_PATTERN.test(explicit)) {
      return {};
    }
    return {
      [DEV_SYNTHETIC_OWNER_HEADER]: explicit,
    };
  }

  let candidate: string | null = null;
  if (typeof window !== "undefined") {
    try {
      candidate = window.localStorage.getItem(DEV_SYNTHETIC_OWNER_STORAGE_KEY);
    } catch {
      candidate = null;
    }
  }

  const normalized =
    candidate !== null && OWNER_ID_PATTERN.test(candidate.trim())
      ? candidate.trim()
      : DEFAULT_LOCAL_DEV_OWNER_ID;

  return {
    [DEV_SYNTHETIC_OWNER_HEADER]: normalized,
  };
}

/**
 * Builds standard request headers for client-side API calls (timezone + local-dev-only synthetic identity).
 */
export function buildApiRequestHeaders(extraHeaders?: HeadersInit): Record<string, string> {
  const headers: Record<string, string> = {
    "x-timezone": resolveClientTimezone(),
    ...resolveLocalDevSyntheticHeaders(),
  };

  if (extraHeaders) {
    const normalized = new Headers(extraHeaders);
    normalized.forEach((value, key) => {
      headers[key] = value;
    });
  }

  return headers;
}

export function setLocalDevSyntheticOwnerId(ownerId: string | null): void {
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined") {
    return;
  }
  try {
    if (ownerId === null || ownerId.trim() === "") {
      window.localStorage.removeItem(DEV_SYNTHETIC_OWNER_STORAGE_KEY);
    } else if (OWNER_ID_PATTERN.test(ownerId.trim())) {
      window.localStorage.setItem(DEV_SYNTHETIC_OWNER_STORAGE_KEY, ownerId.trim());
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function buildTaskQueryString(params: TaskListQueryParams = {}): string {
  const search = new URLSearchParams();
  if (params.view !== undefined) search.set("view", params.view);
  if (params.status !== undefined) search.set("status", params.status);
  if (params.excludeCompleted !== undefined) {
    search.set("excludeCompleted", String(params.excludeCompleted));
  }
  if (params.priority !== undefined) search.set("priority", params.priority);
  if (params.search !== undefined && params.search.trim().length > 0) {
    search.set("search", params.search.trim());
  }
  if (params.dueBefore !== undefined) search.set("dueBefore", params.dueBefore);
  if (params.dueAfter !== undefined) search.set("dueAfter", params.dueAfter);
  if (params.parentTaskId !== undefined) {
    search.set("parentTaskId", params.parentTaskId === null ? "null" : params.parentTaskId);
  }
  if (params.projectId !== undefined) {
    search.set("projectId", params.projectId === null ? "null" : params.projectId);
  }
  if (params.tagId !== undefined) search.set("tagId", params.tagId);
  if (params.sortBy !== undefined) search.set("sortBy", params.sortBy);
  if (params.sortOrder !== undefined) search.set("sortOrder", params.sortOrder);
  if (params.cursor !== undefined) search.set("cursor", params.cursor);
  if (params.limit !== undefined) search.set("limit", String(params.limit));
  const encoded = search.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
}

export interface ApiFetchOptions extends Omit<RequestInit, "body"> {
  readonly body?: unknown;
}

/**
 * Executes an API request against `/api/*`, enforcing envelope unwrapping and safe error normalization.
 */
export async function apiFetchEnvelope<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<ApiSuccessEnvelope<T>> {
  const { body, headers: extraHeaders, ...rest } = options;

  const headers: Record<string, string> = {
    "x-timezone": resolveClientTimezone(),
    ...resolveLocalDevSyntheticHeaders(),
  };

  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }

  if (extraHeaders) {
    const normalized = new Headers(extraHeaders);
    normalized.forEach((value, key) => {
      headers[key] = value;
    });
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...rest,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiClientError({
      code: "NETWORK_ERROR",
      statusCode: 0,
      message: err instanceof Error ? err.message : "Network request failed.",
    });
  }

  const requestId = response.headers.get("x-request-id") ?? undefined;
  let parsedJson: unknown = null;
  try {
    const text = await response.text();
    if (text.trim().length > 0) {
      parsedJson = JSON.parse(text) as unknown;
    }
  } catch {
    throw new ApiClientError({
      code: response.ok ? "INTERNAL" : "NETWORK_ERROR",
      statusCode: response.status,
      message: "Received malformed JSON response from server.",
      requestId,
    });
  }

  if (!response.ok) {
    const errPayload = parsedJson as Partial<ApiErrorEnvelope> | null;
    const errorObj = errPayload?.error;
    throw new ApiClientError({
      code: typeof errorObj?.code === "string" ? errorObj.code : "INTERNAL",
      statusCode: response.status,
      message:
        typeof errorObj?.message === "string"
          ? errorObj.message
          : `Request failed with status ${response.status}.`,
      details: errorObj?.details,
      requestId,
    });
  }

  return parsedJson as ApiSuccessEnvelope<T>;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const envelope = await apiFetchEnvelope<T>(path, options);
  return envelope.data;
}

export interface TaskPageResult {
  readonly items: readonly TaskDto[];
  readonly pagination: PaginationMeta;
}

export const karyaApi = {
  getHealth(): Promise<HealthDto> {
    return apiFetch<HealthDto>("/api/health", { method: "GET" });
  },

  getReady(): Promise<ReadyDto> {
    return apiFetch<ReadyDto>("/api/ready", { method: "GET" });
  },

  async listTasks(params: TaskListQueryParams = {}): Promise<TaskPageResult> {
    const qs = buildTaskQueryString(params);
    const envelope = await apiFetchEnvelope<TaskDto[]>(`/api/tasks${qs}`, { method: "GET" });
    return {
      items: envelope.data,
      pagination: envelope.meta.pagination ?? {
        nextCursor: null,
        totalCount: envelope.data.length,
        limit: params.limit ?? 20,
      },
    };
  },

  async listPendingTasks(
    params: Omit<TaskListQueryParams, "view" | "status" | "excludeCompleted"> = {},
  ): Promise<TaskPageResult> {
    const qs = buildTaskQueryString(params);
    const envelope = await apiFetchEnvelope<TaskDto[]>(`/api/tasks/pending${qs}`, {
      method: "GET",
    });
    return {
      items: envelope.data,
      pagination: envelope.meta.pagination ?? {
        nextCursor: null,
        totalCount: envelope.data.length,
        limit: params.limit ?? 20,
      },
    };
  },

  getTask(taskId: string, includeDeleted = false): Promise<TaskDto> {
    const suffix = includeDeleted ? "?includeDeleted=true" : "";
    return apiFetch<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}${suffix}`, {
      method: "GET",
    });
  },

  createTask(payload: CreateTaskPayload): Promise<TaskDto> {
    return apiFetch<TaskDto>("/api/tasks", { method: "POST", body: payload });
  },

  updateTask(taskId: string, payload: PatchTaskPayload): Promise<TaskDto> {
    return apiFetch<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      body: payload,
    });
  },

  completeTask(taskId: string, expectedVersion?: number): Promise<TaskDto> {
    return apiFetch<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}/complete`, {
      method: "POST",
      body: expectedVersion !== undefined ? { expectedVersion } : {},
    });
  },

  reopenTask(taskId: string, expectedVersion?: number): Promise<TaskDto> {
    return apiFetch<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}/reopen`, {
      method: "POST",
      body: expectedVersion !== undefined ? { expectedVersion } : {},
    });
  },

  softDeleteTask(taskId: string): Promise<TaskDto> {
    return apiFetch<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: "DELETE",
    });
  },

  restoreTask(taskId: string): Promise<TaskDto> {
    return apiFetch<TaskDto>(`/api/tasks/${encodeURIComponent(taskId)}/restore`, {
      method: "POST",
      body: {},
    });
  },

  initiatePurgeTask(
    taskId: string,
    payload: { readonly conversationId?: string | null; readonly reason?: string } = {},
  ): Promise<PurgeInitiatedDto> {
    return apiFetch<PurgeInitiatedDto>(`/api/tasks/${encodeURIComponent(taskId)}/purge`, {
      method: "POST",
      body: payload,
    });
  },

  getConfirmation(confirmationId: string): Promise<PendingActionDto> {
    return apiFetch<PendingActionDto>(`/api/confirmations/${encodeURIComponent(confirmationId)}`, {
      method: "GET",
    });
  },

  confirmAction(confirmationId: string): Promise<ConfirmationOutcomeDto> {
    return apiFetch<ConfirmationOutcomeDto>(
      `/api/confirmations/${encodeURIComponent(confirmationId)}/confirm`,
      { method: "POST", body: {} },
    );
  },

  cancelAction(confirmationId: string): Promise<ConfirmationOutcomeDto> {
    return apiFetch<ConfirmationOutcomeDto>(
      `/api/confirmations/${encodeURIComponent(confirmationId)}/cancel`,
      { method: "POST", body: {} },
    );
  },

  async listConversations(params?: {
    readonly cursor?: string;
    readonly limit?: number;
  }): Promise<{ readonly items: readonly ConversationDto[]; readonly pagination: PaginationMeta }> {
    const search = new URLSearchParams();
    if (params?.cursor) search.set("cursor", params.cursor);
    if (params?.limit !== undefined) search.set("limit", String(params.limit));
    const qs = search.toString();
    const envelope = await apiFetchEnvelope<ConversationDto[]>(
      `/api/conversations${qs ? `?${qs}` : ""}`,
      { method: "GET" },
    );
    return {
      items: envelope.data,
      pagination: envelope.meta.pagination ?? {
        nextCursor: null,
        totalCount: envelope.data.length,
        limit: params?.limit ?? 20,
      },
    };
  },

  createConversation(title?: string | null): Promise<ConversationDto> {
    return apiFetch<ConversationDto>("/api/conversations", {
      method: "POST",
      body: title !== undefined ? { title } : {},
    });
  },

  getConversation(conversationId: string, limit?: number): Promise<ConversationDetailDto> {
    const qs = limit !== undefined ? `?limit=${limit}` : "";
    return apiFetch<ConversationDetailDto>(
      `/api/conversations/${encodeURIComponent(conversationId)}${qs}`,
      { method: "GET" },
    );
  },

  getTaskCounts(): Promise<TaskCountsSummaryDto> {
    return apiFetch<TaskCountsSummaryDto>("/api/tasks/counts", { method: "GET" });
  },

  listLists(): Promise<ListDto[]> {
    return apiFetch<ListDto[]>("/api/lists", { method: "GET" });
  },

  createList(payload: {
    readonly id?: string;
    readonly name: string;
    readonly color?: PastelColorTokenDto;
    readonly sortOrder?: number;
  }): Promise<ListDto> {
    return apiFetch<ListDto>("/api/lists", { method: "POST", body: payload });
  },

  updateList(
    listId: string,
    payload: {
      readonly name?: string;
      readonly color?: PastelColorTokenDto;
      readonly sortOrder?: number;
    },
  ): Promise<ListDto> {
    return apiFetch<ListDto>(`/api/lists/${encodeURIComponent(listId)}`, {
      method: "PATCH",
      body: payload,
    });
  },

  deleteList(listId: string): Promise<{ readonly deleted: boolean; readonly id: string }> {
    return apiFetch(`/api/lists/${encodeURIComponent(listId)}`, { method: "DELETE" });
  },

  listTags(): Promise<TagDto[]> {
    return apiFetch<TagDto[]>("/api/tags", { method: "GET" });
  },

  createTag(payload: {
    readonly name: string;
    readonly color?: PastelColorTokenDto;
  }): Promise<TagDto> {
    return apiFetch<TagDto>("/api/tags", { method: "POST", body: payload });
  },

  updateTag(
    tagId: string,
    payload: { readonly name?: string; readonly color?: PastelColorTokenDto },
  ): Promise<TagDto> {
    return apiFetch<TagDto>(`/api/tags/${encodeURIComponent(tagId)}`, {
      method: "PATCH",
      body: payload,
    });
  },

  deleteTag(tagId: string): Promise<{ readonly deleted: boolean; readonly id: string }> {
    return apiFetch(`/api/tags/${encodeURIComponent(tagId)}`, { method: "DELETE" });
  },

  listTaskTags(taskId: string): Promise<TagDto[]> {
    return apiFetch<TagDto[]>(`/api/tasks/${encodeURIComponent(taskId)}/tags`, { method: "GET" });
  },

  attachTaskTag(taskId: string, tagId: string): Promise<TagDto[]> {
    return apiFetch<TagDto[]>(`/api/tasks/${encodeURIComponent(taskId)}/tags`, {
      method: "POST",
      body: { tagId },
    });
  },

  detachTaskTag(
    taskId: string,
    tagId: string,
  ): Promise<{ readonly removed: boolean; readonly taskId: string; readonly tagId: string }> {
    return apiFetch(`/api/tasks/${encodeURIComponent(taskId)}/tags/${encodeURIComponent(tagId)}`, {
      method: "DELETE",
    });
  },

  listStickyNotes(): Promise<StickyNoteDto[]> {
    return apiFetch<StickyNoteDto[]>("/api/sticky-notes", { method: "GET" });
  },

  createStickyNote(payload: {
    readonly title: string;
    readonly content?: string;
    readonly color?: PastelColorTokenDto;
    readonly sortOrder?: number;
  }): Promise<StickyNoteDto> {
    return apiFetch<StickyNoteDto>("/api/sticky-notes", { method: "POST", body: payload });
  },

  updateStickyNote(
    noteId: string,
    payload: {
      readonly title?: string;
      readonly content?: string;
      readonly color?: PastelColorTokenDto;
      readonly sortOrder?: number;
    },
  ): Promise<StickyNoteDto> {
    return apiFetch<StickyNoteDto>(`/api/sticky-notes/${encodeURIComponent(noteId)}`, {
      method: "PATCH",
      body: payload,
    });
  },

  deleteStickyNote(noteId: string): Promise<{ readonly deleted: boolean; readonly id: string }> {
    return apiFetch(`/api/sticky-notes/${encodeURIComponent(noteId)}`, { method: "DELETE" });
  },
};
