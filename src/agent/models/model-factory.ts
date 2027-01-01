import type { LanguageModel } from "ai";
import { ModelUnavailableError } from "@/infrastructure/errors";
import { DeterministicMockLanguageModel } from "./mock-language-model";
import {
  validateModelSelectionConfig,
  type MockModelScenario,
  type ModelPurpose,
  type ModelSelectionConfig,
  type ProviderModelAdapter,
} from "./types";

export interface ModelFactoryDependencies {
  readonly config?: Partial<ModelSelectionConfig>;
  readonly providerAdapters?: ReadonlyMap<string, ProviderModelAdapter>;
  readonly scenarios?: readonly MockModelScenario[];
  readonly defaultResponseChunks?: readonly string[];
}

export interface ModelFactory {
  readonly mode: "mock" | "provider";
  getConfig(): ModelSelectionConfig;
  getModel(
    purpose: ModelPurpose,
    overrides?: {
      readonly providerId?: string;
      readonly modelId?: string;
      readonly scenarios?: readonly MockModelScenario[];
    },
  ): LanguageModel;
}

const DEFAULT_MODEL_CONFIG: ModelSelectionConfig = {
  mode: "mock",
  modelId: "mock-deterministic-v1",
  requestTimeoutMs: 15_000,
  maxOutputTokens: 2048,
  allowLiveProviders: false,
};

/**
 * Provider-agnostic ModelFactory enforcing fail-closed provider boundaries when mock mode or allowLiveProviders=false is active.
 */
export class DefaultModelFactory implements ModelFactory {
  private readonly config: ModelSelectionConfig;
  private readonly providerAdapters: ReadonlyMap<string, ProviderModelAdapter>;
  private readonly scenarios: readonly MockModelScenario[];
  private readonly defaultResponseChunks: readonly string[] | undefined;

  constructor(deps: ModelFactoryDependencies = {}) {
    this.config = validateModelSelectionConfig({
      ...DEFAULT_MODEL_CONFIG,
      ...deps.config,
    });
    this.providerAdapters = deps.providerAdapters ?? new Map<string, ProviderModelAdapter>();
    this.scenarios = deps.scenarios ?? [];
    this.defaultResponseChunks = deps.defaultResponseChunks;
  }

  get mode(): "mock" | "provider" {
    return this.config.mode;
  }

  getConfig(): ModelSelectionConfig {
    return { ...this.config };
  }

  getModel(
    purpose: ModelPurpose,
    overrides?: {
      readonly providerId?: string;
      readonly modelId?: string;
      readonly scenarios?: readonly MockModelScenario[];
    },
  ): LanguageModel {
    const requestedProvider = overrides?.providerId ?? this.config.providerId;
    const targetModelId = overrides?.modelId ?? this.config.modelId;

    if (this.config.mode === "mock") {
      if (requestedProvider !== undefined && requestedProvider !== "nudge-mock") {
        throw new ModelUnavailableError(
          `Provider "${requestedProvider}" is disabled because AI_MODE is mock.`,
        );
      }

      return new DeterministicMockLanguageModel({
        modelId: targetModelId,
        provider: "nudge-mock",
        purpose,
        scenarios: overrides?.scenarios ?? this.scenarios,
        defaultResponseChunks: this.defaultResponseChunks,
      });
    }

    if (this.config.allowLiveProviders !== true) {
      throw new ModelUnavailableError(
        "Live LLM provider integration is disabled because allowLiveProviders is false.",
      );
    }

    if (!requestedProvider || requestedProvider.trim().length === 0) {
      throw new ModelUnavailableError("No live providerId is configured in ModelFactory.");
    }

    const adapter = this.providerAdapters.get(requestedProvider);
    if (adapter === undefined) {
      throw new ModelUnavailableError(
        `No registered ProviderModelAdapter found for provider "${requestedProvider}".`,
      );
    }

    return adapter.createLanguageModel(targetModelId, this.config);
  }
}

export function createModelFactory(deps: ModelFactoryDependencies = {}): ModelFactory {
  return new DefaultModelFactory(deps);
}
