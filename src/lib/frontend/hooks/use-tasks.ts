"use client";

import useSWR, { useSWRConfig } from "swr";
import { ApiClientError, buildTaskQueryString, karyaApi } from "@/lib/frontend/api-client";
import type { TaskPageResult } from "@/lib/frontend/api-client";
import type {
  ConfirmationOutcomeDto,
  CreateTaskPayload,
  PatchTaskPayload,
  PurgeInitiatedDto,
  TaskDto,
  TaskListQueryParams,
} from "@/lib/frontend/types";

export const TASKS_CACHE_PREFIX = "/api/tasks";

export function buildTasksSwrKey(params: TaskListQueryParams = {}): string {
  return `${TASKS_CACHE_PREFIX}${buildTaskQueryString(params)}`;
}

export function buildPendingTasksSwrKey(
  params: Omit<TaskListQueryParams, "view" | "status" | "excludeCompleted"> = {},
): string {
  return `/api/tasks/pending${buildTaskQueryString(params)}`;
}

export function useTaskList(
  params: TaskListQueryParams = {},
  options: { readonly paused?: boolean } = {},
) {
  const key = options.paused ? null : buildTasksSwrKey(params);
  return useSWR<TaskPageResult, ApiClientError>(key, () => karyaApi.listTasks(params));
}

export function usePendingTasks(
  params: Omit<TaskListQueryParams, "view" | "status" | "excludeCompleted"> = {},
  options: { readonly paused?: boolean } = {},
) {
  const key = options.paused ? null : buildPendingTasksSwrKey(params);
  return useSWR<TaskPageResult, ApiClientError>(key, () => karyaApi.listPendingTasks(params));
}

export function useSubtasks(parentTaskId: string | null) {
  const key = parentTaskId
    ? buildTasksSwrKey({ parentTaskId, sortBy: "createdAt", sortOrder: "asc", limit: 50 })
    : null;
  return useSWR<TaskPageResult, ApiClientError>(key, () =>
    karyaApi.listTasks({
      parentTaskId: parentTaskId ?? undefined,
      sortBy: "createdAt",
      sortOrder: "asc",
      limit: 50,
    }),
  );
}

export function useTaskDetail(taskId: string | null, includeDeleted = false) {
  const key = taskId
    ? `${TASKS_CACHE_PREFIX}/${encodeURIComponent(taskId)}${includeDeleted ? "?includeDeleted=true" : ""}`
    : null;
  return useSWR<TaskDto, ApiClientError>(key, () =>
    karyaApi.getTask(taskId as string, includeDeleted),
  );
}

export type MutationResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ApiClientError; readonly isConflict: boolean };

function normalizeError(err: unknown): ApiClientError {
  if (err instanceof ApiClientError) {
    return err;
  }
  return new ApiClientError({
    code: "INTERNAL",
    statusCode: 500,
    message: err instanceof Error ? err.message : "Unexpected error communicating with Karya API.",
  });
}

/**
 * Provides SWR-backed task mutations that preserve `expectedVersion`, normalize HTTP 409
 * optimistic concurrency conflicts, and revalidate all task list/detail caches across views.
 */
export function useTaskMutations() {
  const { mutate } = useSWRConfig();

  const revalidateTasks = async () => {
    await mutate(
      (key) => typeof key === "string" && key.startsWith(TASKS_CACHE_PREFIX),
      undefined,
      { populateCache: false, revalidate: true },
    );
  };

  const runMutation = async <T>(operation: () => Promise<T>): Promise<MutationResult<T>> => {
    try {
      const data = await operation();
      await revalidateTasks();
      return { ok: true, data };
    } catch (err) {
      const normalized = normalizeError(err);
      if (normalized.isConflict) {
        await revalidateTasks();
      }
      return {
        ok: false,
        error: normalized,
        isConflict: normalized.isConflict,
      };
    }
  };

  return {
    revalidateTasks,
    createTask: (payload: CreateTaskPayload) => runMutation(() => karyaApi.createTask(payload)),
    updateTask: (taskId: string, payload: PatchTaskPayload) =>
      runMutation(() => karyaApi.updateTask(taskId, payload)),
    completeTask: (taskId: string, expectedVersion?: number) =>
      runMutation(() => karyaApi.completeTask(taskId, expectedVersion)),
    reopenTask: (taskId: string, expectedVersion?: number) =>
      runMutation(() => karyaApi.reopenTask(taskId, expectedVersion)),
    softDeleteTask: (taskId: string) => runMutation(() => karyaApi.softDeleteTask(taskId)),
    restoreTask: (taskId: string) => runMutation(() => karyaApi.restoreTask(taskId)),
    initiatePurgeTask: (
      taskId: string,
      payload?: { readonly conversationId?: string | null; readonly reason?: string },
    ): Promise<MutationResult<PurgeInitiatedDto>> =>
      runMutation(() => karyaApi.initiatePurgeTask(taskId, payload)),
    confirmPurge: (confirmationId: string): Promise<MutationResult<ConfirmationOutcomeDto>> =>
      runMutation(() => karyaApi.confirmAction(confirmationId)),
    cancelPurge: (confirmationId: string): Promise<MutationResult<ConfirmationOutcomeDto>> =>
      runMutation(() => karyaApi.cancelAction(confirmationId)),
  };
}
