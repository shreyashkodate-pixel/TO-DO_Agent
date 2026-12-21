import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { ModelUnavailableError } from "@/infrastructure/errors";
import type { ModelSelectionConfig, ProviderModelAdapter } from "./types";

function createTimeoutFetch(timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parentSignal = init?.signal;
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) {
        clearTimeout(timer);
        throw parentSignal.reason ?? new Error("Request aborted.");
      }
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
    try {
      return await fetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener("abort", onParentAbort);
      }
    }
  };
}

/**
 * ProviderModelAdapter for Google Gemini via @ai-sdk/google (OD-010).
 * Enforces per-request timeout derived from ModelSelectionConfig.requestTimeoutMs.
 */
export function createGeminiProviderAdapter(apiKey: string): ProviderModelAdapter {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new ModelUnavailableError("GEMINI_API_KEY is required for Gemini provider.");
  }

  return {
    providerId: "gemini",
    createLanguageModel(modelId: string, config?: ModelSelectionConfig): LanguageModel {
      const timeoutMs = config?.requestTimeoutMs;
      const google = createGoogleGenerativeAI({
        apiKey: trimmedKey,
        ...(timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0
          ? { fetch: createTimeoutFetch(timeoutMs) }
          : {}),
      });
      return google(modelId);
    },
  };
}
