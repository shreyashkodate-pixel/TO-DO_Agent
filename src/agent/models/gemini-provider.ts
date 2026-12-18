import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { ModelUnavailableError } from "@/infrastructure/errors";
import type { ProviderModelAdapter } from "./types";

/**
 * ProviderModelAdapter for Google Gemini via @ai-sdk/google (OD-010).
 */
export function createGeminiProviderAdapter(apiKey: string): ProviderModelAdapter {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new ModelUnavailableError("GEMINI_API_KEY is required for Gemini provider.");
  }

  const google = createGoogleGenerativeAI({ apiKey: trimmedKey });

  return {
    providerId: "gemini",
    createLanguageModel(modelId: string): LanguageModel {
      return google(modelId);
    },
  };
}
