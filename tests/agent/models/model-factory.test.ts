import { generateText, streamText } from "ai";
import { describe, expect, it } from "vitest";
import { ModelUnavailableError, RateLimitedError, ValidationError } from "@/infrastructure/errors";
import { DeterministicMockLanguageModel } from "@/agent/models/mock-language-model";
import { createModelFactory } from "@/agent/models/model-factory";
import { normalizeModelError, type ProviderModelAdapter } from "@/agent/models/types";

describe("agent/models ModelFactory & DeterministicMockLanguageModel", () => {
  it("fails closed when unapproved providers or live mode are requested while OD-010 is OPEN", () => {
    const factory = createModelFactory();
    expect(factory.mode).toBe("mock");
    expect(factory.getConfig().modelId).toBe("mock-deterministic-v1");

    expect(() => factory.getModel("orchestrator", { providerId: "unapproved-provider" })).toThrow(
      ModelUnavailableError,
    );

    const providerBlocked = createModelFactory({
      config: { mode: "provider", providerId: "custom-adapter", allowLiveProviders: false },
    });
    expect(() => providerBlocked.getModel("specialist")).toThrow(ModelUnavailableError);

    const missingProviderId = createModelFactory({
      config: { mode: "provider", allowLiveProviders: true },
    });
    expect(() => missingProviderId.getModel("specialist")).toThrow(ModelUnavailableError);

    const missingAdapter = createModelFactory({
      config: { mode: "provider", providerId: "unknown-id", allowLiveProviders: true },
    });
    expect(() => missingAdapter.getModel("specialist")).toThrow(ModelUnavailableError);

    expect(() => createModelFactory({ config: { modelId: "   " } })).toThrow(ValidationError);
    expect(() => createModelFactory({ config: { requestTimeoutMs: 50 } })).toThrow(ValidationError);
    expect(() => createModelFactory({ config: { maxOutputTokens: 0 } })).toThrow(ValidationError);
  });

  it("supports provider adapter switching without changing orchestrator/agent call sites", async () => {
    const stubModel = new DeterministicMockLanguageModel({
      modelId: "stub-adapter-v1",
      provider: "custom-adapter",
      defaultResponseChunks: ["Adapter ", "response"],
    });
    const adapter: ProviderModelAdapter = {
      providerId: "custom-adapter",
      createLanguageModel: () => stubModel,
    };

    const factory = createModelFactory({
      config: { mode: "provider", providerId: "custom-adapter", allowLiveProviders: true },
      providerAdapters: new Map([[adapter.providerId, adapter]]),
    });

    const model = factory.getModel("specialist");
    const gen = await generateText({ model, prompt: "Say hi" });
    expect(gen.text).toBe("Adapter response");
  });

  it("streams text chunks, tool calls, partial errors, rate limits, and AbortSignal cleanly", async () => {
    const model = new DeterministicMockLanguageModel({
      scenarios: [
        {
          id: "tool-step-sequence",
          match: (ctx) => ctx.latestUserText.includes("create"),
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "createTask", input: { title: "Draft specs" } }],
            },
            { type: "text", chunks: ["Created ", "successfully."] },
          ],
        },
        {
          id: "rate-limit",
          match: (ctx) => ctx.latestUserText.includes("ratelimit"),
          steps: [{ type: "error", code: "RATE_LIMITED", message: "Too many requests" }],
        },
        {
          id: "wait-abort",
          match: (ctx) => ctx.latestUserText.includes("hang"),
          steps: [{ type: "wait-abort", chunksBeforeWait: ["Starting..."], maxWaitMs: 2000 }],
        },
      ],
    });

    // Multi-step generate/stream sequence test via doGenerate directly
    const step1 = await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "create task" }] }],
    });
    expect(step1.finishReason.unified).toBe("tool-calls");

    const streamRes = streamText({
      model,
      prompt: "create continuation",
    });
    let text = "";
    for await (const delta of streamRes.textStream) {
      text += delta;
    }
    expect(text).toBe("Created successfully.");

    model.resetCursor();
    await expect(
      model.doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "trigger ratelimit" }] }],
      }),
    ).rejects.toBeInstanceOf(RateLimitedError);

    // doStream error, pre-aborted signal, partial-then-error, and wait-abort paths
    const errModel = new DeterministicMockLanguageModel({
      scenarios: [
        {
          id: "stream-unavail",
          match: (ctx) => ctx.latestUserText.includes("unavailable"),
          steps: [{ type: "error", message: "Provider offline" }],
        },
        {
          id: "partial-err",
          match: (ctx) => ctx.latestUserText.includes("partial"),
          steps: [
            {
              type: "partial-then-error",
              chunks: ["Hello "],
              errorMessage: "Dropped chunk",
            },
          ],
        },
        {
          id: "preabort-stream",
          steps: [{ type: "wait-abort", chunksBeforeWait: ["A"], maxWaitMs: 30 }],
        },
      ],
    });
    await expect(
      errModel.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: "unavailable" }] }],
      }),
    ).rejects.toBeInstanceOf(ModelUnavailableError);

    errModel.resetCursor();
    await expect(
      errModel.doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "partial" }] }],
      }),
    ).rejects.toBeInstanceOf(ModelUnavailableError);

    errModel.resetCursor();
    const { stream: partialStream } = await errModel.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "partial" }] }],
    });
    const reader = partialStream.getReader();
    const collectedTypes: string[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      collectedTypes.push(value.type);
    }
    expect(collectedTypes).toContain("error");

    const preAborted = new AbortController();
    preAborted.abort(new Error("Already cancelled"));
    await expect(
      errModel.doStream({
        abortSignal: preAborted.signal,
        prompt: [{ role: "user", content: [{ type: "text", text: "wait" }] }],
      }),
    ).rejects.toThrow("Already cancelled");

    model.resetCursor();
    const ac = new AbortController();
    const hangPromise = model.doGenerate({
      abortSignal: ac.signal,
      prompt: [{ role: "user", content: [{ type: "text", text: "hang forever" }] }],
    });
    ac.abort(new Error("User pressed stop"));
    await expect(hangPromise).rejects.toThrow("User pressed stop");

    expect(normalizeModelError(new RateLimitedError()).retryable).toBe(true);
    expect(normalizeModelError(new ModelUnavailableError()).retryable).toBe(true);
    expect(normalizeModelError(new ValidationError()).retryable).toBe(false);
    expect(normalizeModelError(new Error("Request timed out")).appError).toBeInstanceOf(
      ModelUnavailableError,
    );
    expect(normalizeModelError(new Error("429 rate limit hit")).appError).toBeInstanceOf(
      RateLimitedError,
    );
    expect(normalizeModelError("unexpected unknown").appError).toBeInstanceOf(
      ModelUnavailableError,
    );
  });
});
