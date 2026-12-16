import type { LanguageModel } from "ai";
import {
  AppError,
  ModelUnavailableError,
  RateLimitedError,
  ValidationError,
} from "@/infrastructure/errors";

export type LanguageModelV4Contract = Extract<LanguageModel, { specificationVersion: "v4" }>;
export type LanguageModelV4CallOptions = Parameters<LanguageModelV4Contract["doStream"]>[0];
export type LanguageModelV4StreamPart =
  Awaited<ReturnType<LanguageModelV4Contract["doStream"]>>["stream"] extends ReadableStream<
    infer TPart
  >
    ? TPart
    : never;
export type LanguageModelV4GenerateResult = Awaited<
  ReturnType<LanguageModelV4Contract["doGenerate"]>
>;

export type ModelPurpose = "orchestrator" | "specialist";

export interface ModelSelectionConfig {
  readonly mode: "mock" | "provider";
  readonly modelId: string;
  readonly providerId?: string;
  readonly requestTimeoutMs: number;
  readonly maxOutputTokens?: number;
  readonly allowLiveProviders?: boolean;
}

export interface ProviderModelAdapter {
  readonly providerId: string;
  createLanguageModel(modelId: string, config: ModelSelectionConfig): LanguageModel;
}

export interface MockToolCallSpec {
  readonly toolCallId?: string;
  readonly toolName: string;
  readonly input: unknown;
}

export type MockScriptStep =
  | {
      readonly type: "text";
      readonly chunks: readonly string[];
      readonly inputTokens?: number;
      readonly outputTokens?: number;
    }
  | {
      readonly type: "tool-calls";
      readonly calls: readonly MockToolCallSpec[];
      readonly inputTokens?: number;
      readonly outputTokens?: number;
    }
  | {
      readonly type: "partial-then-error";
      readonly chunks: readonly string[];
      readonly errorMessage: string;
      readonly retryable?: boolean;
    }
  | {
      readonly type: "error";
      readonly code?: "MODEL_UNAVAILABLE" | "RATE_LIMITED";
      readonly message: string;
    }
  | {
      readonly type: "wait-abort";
      readonly chunksBeforeWait?: readonly string[];
      readonly maxWaitMs?: number;
    };

export interface MockMatchContext {
  readonly purpose: ModelPurpose;
  readonly callIndex: number;
  readonly latestUserText: string;
  readonly hasToolResults: boolean;
}

export interface MockModelScenario {
  readonly id: string;
  readonly match?: (context: MockMatchContext) => boolean;
  readonly steps: readonly MockScriptStep[];
}

export interface NormalizedModelFailure {
  readonly appError: AppError;
  readonly retryable: boolean;
}

export function normalizeModelError(error: unknown): NormalizedModelFailure {
  if (error instanceof RateLimitedError) {
    return { appError: error, retryable: true };
  }
  if (error instanceof ModelUnavailableError) {
    return { appError: error, retryable: true };
  }
  if (error instanceof AppError) {
    return { appError: error, retryable: false };
  }

  const rawMessage = error instanceof Error ? error.message.toLowerCase() : "";
  if (rawMessage.includes("rate limit") || rawMessage.includes("429")) {
    return {
      appError: new RateLimitedError("The AI provider rate limit was exceeded."),
      retryable: true,
    };
  }
  if (rawMessage.includes("timeout") || rawMessage.includes("timed out")) {
    return {
      appError: new ModelUnavailableError("The AI model request timed out."),
      retryable: true,
    };
  }

  return {
    appError: new ModelUnavailableError("The AI model provider could not complete the request."),
    retryable: false,
  };
}

export function validateModelSelectionConfig(config: ModelSelectionConfig): ModelSelectionConfig {
  if (typeof config.modelId !== "string" || config.modelId.trim().length === 0) {
    throw new ValidationError("ModelSelectionConfig.modelId must be a non-empty string.");
  }
  if (
    !Number.isFinite(config.requestTimeoutMs) ||
    config.requestTimeoutMs < 100 ||
    config.requestTimeoutMs > 120_000
  ) {
    throw new ValidationError(
      "ModelSelectionConfig.requestTimeoutMs must be between 100 and 120000 ms.",
    );
  }
  if (
    config.maxOutputTokens !== undefined &&
    (!Number.isInteger(config.maxOutputTokens) ||
      config.maxOutputTokens < 1 ||
      config.maxOutputTokens > 32_768)
  ) {
    throw new ValidationError(
      "ModelSelectionConfig.maxOutputTokens must be an integer between 1 and 32768.",
    );
  }
  return config;
}
