import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildWavFromPcm16,
  parseSampleRateFromMime,
  resolveGeminiTtsVoiceName,
  synthesizeGeminiSpeech,
} from "@/agent/models/gemini-tts";
import { createApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { POST as ttsPost } from "@/app/api/voice/tts/route";
import { parseEnv } from "@/infrastructure/env";
import { ModelUnavailableError, RateLimitedError, ValidationError } from "@/infrastructure/errors";

function makeTtsRequest(body: unknown, ownerId = "wp4d-owner"): Request {
  return new Request("http://localhost/api/voice/tts", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-timezone": "UTC",
      "x-dev-synthetic-owner-id": ownerId,
    },
    body: JSON.stringify(body),
  });
}

describe("WP-4D Voice & Gemini TTS Hardening (API + Unit)", () => {
  beforeEach(() => {
    const env = parseEnv({
      NODE_ENV: "development",
      STORAGE_MODE: "memory",
      AI_MODE: "mock",
      GEMINI_API_KEY: "sentinel-not-used-in-mock-mode",
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
    });
    setTestApiRuntime(createApiRuntime({ env }));
  });

  afterEach(() => {
    setTestApiRuntime(null);
    vi.restoreAllMocks();
  });

  it("strictly respects AI_MODE=mock and returns valid silent WAV without calling live Gemini even if GEMINI_API_KEY is set", async () => {
    const res = await ttsPost(
      makeTtsRequest({
        text: "Namaste, today you have 2 pending tasks.",
        bcp47: "hi-IN",
        voiceName: "Zephyr",
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-karya-tts-mode")).toBe("mock");

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(44);
    expect(Buffer.from(bytes.slice(0, 4)).toString("ascii")).toBe("RIFF");
    expect(Buffer.from(bytes.slice(8, 12)).toString("ascii")).toBe("WAVE");
  });

  it("validates text, bcp47, and rejects unknown fields strictly on /api/voice/tts", async () => {
    const emptyRes = await ttsPost(makeTtsRequest({ text: "   " }));
    expect(emptyRes.status).toBe(400);

    const tooLongRes = await ttsPost(makeTtsRequest({ text: "a".repeat(1501) }));
    expect(tooLongRes.status).toBe(400);

    const badLocaleRes = await ttsPost(makeTtsRequest({ text: "Hello", bcp47: "fr-FR" }));
    expect(badLocaleRes.status).toBe(400);

    const extraKeyRes = await ttsPost(makeTtsRequest({ text: "Hello", unexpected: true }));
    expect(extraKeyRes.status).toBe(400);
  });

  it("honors explicit documented voice names, rejects unsupported voices, and forwards bcp47", async () => {
    expect(resolveGeminiTtsVoiceName("zephyr")).toBe("Zephyr");
    expect(resolveGeminiTtsVoiceName("Puck")).toBe("Puck");
    expect(() => resolveGeminiTtsVoiceName("UnknownVoice")).toThrowError(ValidationError);

    let capturedConfig: Record<string, unknown> | undefined;
    const pcmBase64 = Buffer.alloc(480).toString("base64");
    const result = await synthesizeGeminiSpeech({
      apiKey: "test-key",
      model: "gemini-3.1-flash-tts-preview",
      text: "Hello world",
      bcp47: "mr-IN",
      voiceName: "Aoede",
      generateContentFn: async (params) => {
        capturedConfig = params.config;
        return {
          candidates: [
            {
              content: {
                parts: [{ inlineData: { data: pcmBase64, mimeType: "audio/L16;rate=16000" } }],
              },
            },
          ],
        };
      },
    });

    expect(capturedConfig).toEqual({
      responseModalities: ["AUDIO"],
      speechConfig: {
        languageCode: "mr-IN",
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: "Aoede" },
        },
      },
    });
    expect(result.contentType).toBe("audio/wav");
    // WAV header sample rate at byte offset 24 should be 16000 Hz parsed from MIME
    expect(Buffer.from(result.audioBytes).readUInt32LE(24)).toBe(16000);
  });

  it("parses sample rate safely and builds valid WAV headers", () => {
    expect(parseSampleRateFromMime("audio/L16;codec=pcm;rate=24000")).toBe(24000);
    expect(parseSampleRateFromMime("audio/L16;rate=16000")).toBe(16000);
    expect(parseSampleRateFromMime("audio/L16;rate=999")).toBe(24000);
    expect(parseSampleRateFromMime("audio/pcm")).toBe(24000);
    const wav = buildWavFromPcm16(Buffer.alloc(100), 16000, 1);
    expect(wav.readUInt32LE(24)).toBe(16000);
  });

  it("normalizes 429 quota errors without retrying, retries transient 503 once, and sanitizes auth/secret errors", async () => {
    let calls429 = 0;
    await expect(
      synthesizeGeminiSpeech({
        apiKey: "super-secret-api-key",
        model: "gemini-3.1-flash-tts-preview",
        text: "Test",
        generateContentFn: async () => {
          calls429 += 1;
          throw Object.assign(new Error("Quota exceeded for super-secret-api-key"), {
            status: 429,
          });
        },
      }),
    ).rejects.toBeInstanceOf(RateLimitedError);
    expect(calls429).toBe(1);

    // Auth failure does not retry and never leaks raw key
    let calls401 = 0;
    let caught401: unknown;
    try {
      await synthesizeGeminiSpeech({
        apiKey: "super-secret-api-key",
        model: "gemini-3.1-flash-tts-preview",
        text: "Test",
        generateContentFn: async () => {
          calls401 += 1;
          throw Object.assign(new Error("Invalid key super-secret-api-key"), { status: 401 });
        },
      });
    } catch (err) {
      caught401 = err;
    }
    expect(calls401).toBe(1);
    expect(caught401).toBeInstanceOf(ModelUnavailableError);
    expect((caught401 as Error).message).not.toContain("super-secret-api-key");

    // Transient 503 retries exactly once and succeeds
    let calls503 = 0;
    const pcmBase64 = Buffer.alloc(100).toString("base64");
    const recovered = await synthesizeGeminiSpeech({
      apiKey: "test-key",
      model: "gemini-3.1-flash-tts-preview",
      text: "Test",
      generateContentFn: async () => {
        calls503 += 1;
        if (calls503 === 1) {
          throw Object.assign(new Error("Service unavailable"), {
            status: 503,
            response: { headers: { "retry-after": "0" } },
          });
        }
        return {
          candidates: [
            {
              content: {
                parts: [{ inlineData: { data: pcmBase64, mimeType: "audio/pcm" } }],
              },
            },
          ],
        };
      },
    });
    expect(calls503).toBe(2);
    expect(recovered.contentType).toBe("audio/wav");
  });

  it("rejects timeouts, unsupported MIME types, and empty audio buffers", async () => {
    await expect(
      synthesizeGeminiSpeech({
        apiKey: "test-key",
        model: "gemini-3.1-flash-tts-preview",
        text: "Timeout test",
        timeoutMs: 25,
        generateContentFn: async () => new Promise(() => undefined),
      }),
    ).rejects.toThrow(/timed out/i);

    await expect(
      synthesizeGeminiSpeech({
        apiKey: "test-key",
        model: "gemini-3.1-flash-tts-preview",
        text: "Bad mime",
        generateContentFn: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      data: Buffer.from("abc").toString("base64"),
                      mimeType: "text/html",
                    },
                  },
                ],
              },
            },
          ],
        }),
      }),
    ).rejects.toThrow(/unsupported audio format/i);

    await expect(
      synthesizeGeminiSpeech({
        apiKey: "test-key",
        model: "gemini-3.1-flash-tts-preview",
        text: "Empty",
        generateContentFn: async () => ({
          candidates: [
            { content: { parts: [{ inlineData: { data: "", mimeType: "audio/wav" } }] } },
          ],
        }),
      }),
    ).rejects.toBeInstanceOf(ModelUnavailableError);
  });
});
