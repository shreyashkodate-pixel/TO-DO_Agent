"use client";

import useSWR, { useSWRConfig } from "swr";
import { ApiClientError, karyaApi } from "@/lib/frontend/api-client";
import type {
  ListDto,
  PastelColorTokenDto,
  StickyNoteDto,
  TagDto,
  TaskCountsSummaryDto,
} from "@/lib/frontend/types";
import { TASKS_CACHE_PREFIX } from "./use-tasks";

export const LISTS_CACHE_KEY = "/api/lists";
export const TAGS_CACHE_KEY = "/api/tags";
export const STICKY_NOTES_CACHE_KEY = "/api/sticky-notes";
export const TASK_COUNTS_CACHE_KEY = "/api/tasks/counts";

export function useTaskCounts() {
  return useSWR<TaskCountsSummaryDto, ApiClientError>(TASK_COUNTS_CACHE_KEY, () =>
    karyaApi.getTaskCounts(),
  );
}

export function useLists() {
  return useSWR<ListDto[], ApiClientError>(LISTS_CACHE_KEY, () => karyaApi.listLists());
}

export function useTags() {
  return useSWR<TagDto[], ApiClientError>(TAGS_CACHE_KEY, () => karyaApi.listTags());
}

export function useTaskTags(taskId: string | null) {
  const key = taskId ? `/api/tasks/${encodeURIComponent(taskId)}/tags` : null;
  return useSWR<TagDto[], ApiClientError>(key, () => karyaApi.listTaskTags(taskId as string));
}

export function useStickyNotes() {
  return useSWR<StickyNoteDto[], ApiClientError>(STICKY_NOTES_CACHE_KEY, () =>
    karyaApi.listStickyNotes(),
  );
}

export function useOrganizationMutations() {
  const { mutate } = useSWRConfig();

  const revalidateTasksAndCounts = async () => {
    await mutate(
      (key) => typeof key === "string" && key.startsWith(TASKS_CACHE_PREFIX),
      undefined,
      { populateCache: false, revalidate: true },
    );
  };

  return {
    createList: async (payload: {
      readonly id?: string;
      readonly name: string;
      readonly color?: PastelColorTokenDto;
    }) => {
      const created = await karyaApi.createList(payload);
      await mutate(LISTS_CACHE_KEY);
      return created;
    },
    updateList: async (
      listId: string,
      payload: {
        readonly name?: string;
        readonly color?: PastelColorTokenDto;
        readonly sortOrder?: number;
      },
    ) => {
      const updated = await karyaApi.updateList(listId, payload);
      await mutate(LISTS_CACHE_KEY);
      return updated;
    },
    deleteList: async (listId: string) => {
      const res = await karyaApi.deleteList(listId);
      await Promise.all([mutate(LISTS_CACHE_KEY), revalidateTasksAndCounts()]);
      return res;
    },
    createTag: async (payload: { readonly name: string; readonly color?: PastelColorTokenDto }) => {
      const created = await karyaApi.createTag(payload);
      await mutate(TAGS_CACHE_KEY);
      return created;
    },
    updateTag: async (
      tagId: string,
      payload: { readonly name?: string; readonly color?: PastelColorTokenDto },
    ) => {
      const updated = await karyaApi.updateTag(tagId, payload);
      await mutate(TAGS_CACHE_KEY);
      return updated;
    },
    deleteTag: async (tagId: string) => {
      const res = await karyaApi.deleteTag(tagId);
      await Promise.all([mutate(TAGS_CACHE_KEY), revalidateTasksAndCounts()]);
      return res;
    },
    attachTaskTag: async (taskId: string, tagId: string) => {
      const tags = await karyaApi.attachTaskTag(taskId, tagId);
      await mutate(`/api/tasks/${encodeURIComponent(taskId)}/tags`, tags, { revalidate: false });
      return tags;
    },
    detachTaskTag: async (taskId: string, tagId: string) => {
      await karyaApi.detachTaskTag(taskId, tagId);
      await mutate(`/api/tasks/${encodeURIComponent(taskId)}/tags`);
    },
    createStickyNote: async (payload: {
      readonly title: string;
      readonly content?: string;
      readonly color?: PastelColorTokenDto;
    }) => {
      const created = await karyaApi.createStickyNote(payload);
      await mutate(STICKY_NOTES_CACHE_KEY);
      return created;
    },
    updateStickyNote: async (
      noteId: string,
      payload: {
        readonly title?: string;
        readonly content?: string;
        readonly color?: PastelColorTokenDto;
        readonly sortOrder?: number;
      },
    ) => {
      const updated = await karyaApi.updateStickyNote(noteId, payload);
      await mutate(STICKY_NOTES_CACHE_KEY);
      return updated;
    },
    deleteStickyNote: async (noteId: string) => {
      const res = await karyaApi.deleteStickyNote(noteId);
      await mutate(STICKY_NOTES_CACHE_KEY);
      return res;
    },
  };
}
