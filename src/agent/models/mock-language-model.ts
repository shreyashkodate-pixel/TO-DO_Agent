import { simulateReadableStream } from "ai";
import { ModelUnavailableError, RateLimitedError } from "@/infrastructure/errors";
import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Contract,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
  MockMatchContext,
  MockModelScenario,
  MockScriptStep,
  ModelPurpose,
} from "./types";

export interface DeterministicMockModelOptions {
  readonly modelId?: string;
  readonly provider?: string;
  readonly purpose?: ModelPurpose;
  readonly scenarios?: readonly MockModelScenario[];
  readonly defaultResponseChunks?: readonly string[];
}

function buildUsage(inputTokens = 12, outputTokens = 8) {
  return {
    inputTokens: {
      total: inputTokens,
      noCache: inputTokens,
      cacheRead: 0,
      cacheWrite: 0,
    },
    outputTokens: {
      total: outputTokens,
      text: outputTokens,
      reasoning: 0,
    },
  };
}

function extractMatchContext(
  options: LanguageModelV4CallOptions,
  purpose: ModelPurpose,
  callIndex: number,
): MockMatchContext {
  let latestUserText = "";
  let hasToolResults = false;

  for (const msg of options.prompt) {
    if (msg.role === "tool") {
      hasToolResults = true;
    }
    if (msg.role === "user") {
      if (typeof msg.content === "string") {
        latestUserText = msg.content;
      } else if (Array.isArray(msg.content)) {
        const textParts = msg.content
          .filter((part): part is { type: "text"; text: string } => part.type === "text")
          .map((part) => part.text);
        if (textParts.length > 0) {
          latestUserText = textParts.join("\n");
        }
      }
    }
  }

  return {
    purpose,
    callIndex,
    latestUserText,
    hasToolResults,
  };
}

function serializeToolInput(input: unknown): string {
  if (typeof input === "string") {
    return input;
  }
  return JSON.stringify(input ?? {});
}

function createAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }
  const err = new Error("Mock model execution was aborted.");
  err.name = "AbortError";
  return err;
}

/**
 * Deterministic offline LanguageModelV4 implementation used by ModelFactory under OD-009 while OD-010 is OPEN.
 */
export class DeterministicMockLanguageModel implements LanguageModelV4Contract {
  readonly specificationVersion = "v4" as const;
  readonly provider: string;
  readonly modelId: string;
  readonly supportedUrls: Record<string, RegExp[]> = {};

  private readonly purpose: ModelPurpose;
  private readonly scenarios: readonly MockModelScenario[];
  private readonly defaultResponseChunks: readonly string[];
  private activeScenario: MockModelScenario | null = null;
  private scenarioStepCursor = 0;
  readonly recordedCalls: LanguageModelV4CallOptions[] = [];

  constructor(options: DeterministicMockModelOptions = {}) {
    this.modelId = options.modelId ?? "mock-deterministic-v1";
    this.provider = options.provider ?? "nudge-mock";
    this.purpose = options.purpose ?? "specialist";
    this.scenarios = options.scenarios ?? [];
    this.defaultResponseChunks = options.defaultResponseChunks ?? [
      "Ready to help with your P0 tasks using Karya's offline mock model.",
    ];
  }

  resetCursor(): void {
    this.activeScenario = null;
    this.scenarioStepCursor = 0;
  }

  private resolveStep(options: LanguageModelV4CallOptions): MockScriptStep {
    const callIndex = this.recordedCalls.length - 1;
    const matchCtx = extractMatchContext(options, this.purpose, callIndex);

    if (this.activeScenario === null) {
      const matched = this.scenarios.find((s) => (s.match ? s.match(matchCtx) : true)) ?? null;
      this.activeScenario = matched;
      this.scenarioStepCursor = 0;
    }

    if (
      this.activeScenario !== null &&
      this.scenarioStepCursor < this.activeScenario.steps.length
    ) {
      const step = this.activeScenario.steps[this.scenarioStepCursor]!;
      this.scenarioStepCursor += 1;
      return step;
    }

    return {
      type: "text",
      chunks: this.defaultResponseChunks,
    };
  }

  async doGenerate(options: LanguageModelV4CallOptions): Promise<LanguageModelV4GenerateResult> {
    this.recordedCalls.push(options);
    if (options.abortSignal?.aborted) {
      throw createAbortError(options.abortSignal);
    }

    const step = this.resolveStep(options);
    const callNumber = this.recordedCalls.length;

    if (step.type === "error") {
      if (step.code === "RATE_LIMITED") {
        throw new RateLimitedError(step.message);
      }
      throw new ModelUnavailableError(step.message);
    }

    if (step.type === "partial-then-error") {
      throw new ModelUnavailableError(step.errorMessage);
    }

    if (step.type === "wait-abort") {
      return await new Promise<never>((_resolve, reject) => {
        const timeoutMs = step.maxWaitMs ?? 5000;
        const timer = setTimeout(() => {
          reject(new ModelUnavailableError("Mock model wait-abort timed out."));
        }, timeoutMs);
        options.abortSignal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(createAbortError(options.abortSignal));
          },
          { once: true },
        );
      });
    }

    if (step.type === "tool-calls") {
      return {
        content: step.calls.map((call, idx) => ({
          type: "tool-call" as const,
          toolCallId: call.toolCallId ?? `mock-call-${callNumber}-${idx + 1}`,
          toolName: call.toolName,
          input: serializeToolInput(call.input),
        })),
        finishReason: { unified: "tool-calls", raw: undefined },
        usage: buildUsage(step.inputTokens ?? 20, step.outputTokens ?? 15),
        warnings: [],
      };
    }

    return {
      content: [{ type: "text", text: step.chunks.join("") }],
      finishReason: { unified: "stop", raw: undefined },
      usage: buildUsage(step.inputTokens ?? 14, step.outputTokens ?? step.chunks.join("").length),
      warnings: [],
    };
  }

  async doStream(options: LanguageModelV4CallOptions) {
    this.recordedCalls.push(options);
    if (options.abortSignal?.aborted) {
      throw createAbortError(options.abortSignal);
    }

    const step = this.resolveStep(options);
    const callNumber = this.recordedCalls.length;
    const textId = `txt-${callNumber}`;

    if (step.type === "error") {
      if (step.code === "RATE_LIMITED") {
        throw new RateLimitedError(step.message);
      }
      throw new ModelUnavailableError(step.message);
    }

    if (step.type === "wait-abort") {
      const abortSignal = options.abortSignal;
      const stream = new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          if (step.chunksBeforeWait && step.chunksBeforeWait.length > 0) {
            controller.enqueue({ type: "text-start", id: textId });
            for (const chunk of step.chunksBeforeWait) {
              controller.enqueue({ type: "text-delta", id: textId, delta: chunk });
            }
          }

          if (abortSignal?.aborted) {
            controller.error(createAbortError(abortSignal));
            return;
          }

          const timeoutMs = step.maxWaitMs ?? 5000;
          const timer = setTimeout(() => {
            controller.error(new ModelUnavailableError("Mock model stream timed out."));
          }, timeoutMs);

          abortSignal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              controller.error(createAbortError(abortSignal));
            },
            { once: true },
          );
        },
      });
      return { stream };
    }

    if (step.type === "partial-then-error") {
      const parts: LanguageModelV4StreamPart[] = [
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: textId },
        ...step.chunks.map((chunk) => ({
          type: "text-delta" as const,
          id: textId,
          delta: chunk,
        })),
        {
          type: "error",
          error: new ModelUnavailableError(step.errorMessage),
        },
        {
          type: "finish",
          finishReason: { unified: "error", raw: undefined },
          usage: buildUsage(10, 4),
        },
      ];
      return {
        stream: simulateReadableStream({ chunks: parts }),
      };
    }

    if (step.type === "tool-calls") {
      const parts: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] }];
      for (let i = 0; i < step.calls.length; i++) {
        const call = step.calls[i]!;
        const toolCallId = call.toolCallId ?? `mock-call-${callNumber}-${i + 1}`;
        const inputJson = serializeToolInput(call.input);
        parts.push({
          type: "tool-input-start",
          id: toolCallId,
          toolName: call.toolName,
        });
        parts.push({
          type: "tool-input-delta",
          id: toolCallId,
          delta: inputJson,
        });
        parts.push({
          type: "tool-input-end",
          id: toolCallId,
        });
        parts.push({
          type: "tool-call",
          toolCallId,
          toolName: call.toolName,
          input: inputJson,
        });
      }
      parts.push({
        type: "finish",
        finishReason: { unified: "tool-calls", raw: undefined },
        usage: buildUsage(step.inputTokens ?? 20, step.outputTokens ?? 15),
      });
      return {
        stream: simulateReadableStream({ chunks: parts }),
      };
    }

    const parts: LanguageModelV4StreamPart[] = [
      { type: "stream-start", warnings: [] },
      { type: "text-start", id: textId },
      ...step.chunks.map((chunk) => ({
        type: "text-delta" as const,
        id: textId,
        delta: chunk,
      })),
      { type: "text-end", id: textId },
      {
        type: "finish",
        finishReason: { unified: "stop", raw: undefined },
        usage: buildUsage(step.inputTokens ?? 12, step.outputTokens ?? step.chunks.join("").length),
      },
    ];

    return {
      stream: simulateReadableStream({ chunks: parts }),
    };
  }
}
