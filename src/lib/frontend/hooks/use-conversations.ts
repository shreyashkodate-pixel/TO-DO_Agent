"use client";

import useSWR, { useSWRConfig } from "swr";
import { ApiClientError, karyaApi } from "@/lib/frontend/api-client";
import { TASKS_CACHE_PREFIX } from "@/lib/frontend/hooks/use-tasks";
import type { ConversationDetailDto, ConversationDto, PaginationMeta } from "@/lib/frontend/types";

export const CONVERSATIONS_CACHE_PREFIX = "/api/conversations";

export function useConversationsList(limit = 20) {
  return useSWR<
    { readonly items: readonly ConversationDto[]; readonly pagination: PaginationMeta },
    ApiClientError
  >(`${CONVERSATIONS_CACHE_PREFIX}?limit=${limit}`, () => karyaApi.listConversations({ limit }));
}

export function useConversationDetail(conversationId: string | null, limit = 30) {
  const key = conversationId
    ? `${CONVERSATIONS_CACHE_PREFIX}/${encodeURIComponent(conversationId)}?limit=${limit}`
    : null;
  return useSWR<ConversationDetailDto, ApiClientError>(key, () =>
    karyaApi.getConversation(conversationId as string, limit),
  );
}

/**
 * Provides cross-mode cache synchronization helpers ensuring Agentic tool runs and
 * confirmation resolutions immediately revalidate Traditional task views (and vice versa).
 */
export function useCrossModeRevalidation() {
  const { mutate } = useSWRConfig();

  const revalidateTasksAndConversations = async () => {
    await Promise.all([
      mutate((key) => typeof key === "string" && key.startsWith(TASKS_CACHE_PREFIX), undefined, {
        populateCache: false,
        revalidate: true,
      }),
      mutate(
        (key) => typeof key === "string" && key.startsWith(CONVERSATIONS_CACHE_PREFIX),
        undefined,
        { populateCache: false, revalidate: true },
      ),
    ]);
  };

  return { revalidateTasksAndConversations };
}
