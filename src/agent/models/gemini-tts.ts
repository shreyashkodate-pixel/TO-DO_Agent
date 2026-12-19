import { GoogleGenAI } from "@google/genai";
import { ModelUnavailableError, RateLimitedError, ValidationError } from "@/infrastructure/errors";

export const DEFAULT_GEMINI_TTS_TIMEOUT_MS = 15_000;
export const MAX_GEMINI_TTS_RETRY_DELAY_MS = 2_000;
export const MAX_GEMINI_TTS_AUDIO_BYTES = 5 * 1024 * 1024;
export const DEFAULT_PCM_SAMPLE_RATE = 24_000;
export const DEFAULT_GEMINI_TTS_VOICE = "Kore";

/**
 * Documented Gemini TTS prebuilt voice names.
 * No invented locale-to-voice mappings are applied; callers control voice selection explicitly.
 */
export const SUPPORTED_GEMINI_TTS_VOICES = [
  "Zephyr",
  "Puck",
  "Charon",
  "Kore",
  "Fenrir",
  "Leda",
  "Orus",
  "Aoede",
  "Callirrhoe",
  "Autonoe",
  "Enceladus",
  "Iapetus",
  "Umbriel",
  "Algieba",
  "Despina",
  "Erinome",
  "Algenib",
  "Rasalgethi",
  "Laomedeia",
  "Achernar",
  "Alnilam",
  "Schedar",
  "Gacrux",
  "Pulcherrima",
  "Achird",
  "Zubenelgenubi",
  "Vindemiatrix",
  "Sadachbia",
  "Sadaltager",
  "Sulafat",
] as const;

export type SupportedGeminiTtsVoice = (typeof SUPPORTED_GEMINI_TTS_VOICES)[number];

const SUPPORTED_VOICE_LOOKUP = new Map<string, SupportedGeminiTtsVoice>(
  SUPPORTED_GEMINI_TTS_VOICES.map((v) => [v.toLowerCase(), v]),
);

const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/l16",
  "audio/pcm",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/flac",
  "audio/webm",
] as const;

export function resolveGeminiTtsVoiceName(rawVoiceName?: string | null): SupportedGeminiTtsVoice {
  if (rawVoiceName === undefined || rawVoiceName === null || rawVoiceName.trim() === "") {
    return DEFAULT_GEMINI_TTS_VOICE;
  }
  const matched = SUPPORTED_VOICE_LOOKUP.get(rawVoiceName.trim().toLowerCase());
  if (!matched) {
    throw new ValidationError(
      `Unsupported Gemini TTS voice. Choose one of the documented prebuilt voices.`,
    );
  }
  return matched;
}

export function parseSampleRateFromMime(mimeType: string): number {
  const match = /\brate=(\d{4,6})\b/i.exec(mimeType);
  if (!match?.[1]) {
    return DEFAULT_PCM_SAMPLE_RATE;
  }
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed < 8_000 || parsed > 48_000) {
    return DEFAULT_PCM_SAMPLE_RATE;
  }
  return parsed;
}

export function buildWavFromPcm16(
  pcmBytes: Buffer,
  sampleRate = DEFAULT_PCM_SAMPLE_RATE,
  channels = 1,
): Buffer {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBytes.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBytes.length, 40);
  return Buffer.concat([header, pcmBytes]);
}

export interface SpeechSynthesisResult {
  readonly audioBytes: Uint8Array;
  readonly contentType: string;
}

/**
 * Deterministic silent WAV generator for `AI_MODE=mock` and offline CI.
 * Never makes external network calls or requires provider credentials.
 */
export function synthesizeMockSpeech(): SpeechSynthesisResult {
  const sampleCount = 2400; // 100ms of silence at 24kHz mono 16-bit PCM
  const pcm = Buffer.alloc(sampleCount * 2);
  const wav = buildWavFromPcm16(pcm, DEFAULT_PCM_SAMPLE_RATE, 1);
  return {
    audioBytes: new Uint8Array(wav),
    contentType: "audio/wav",
  };
}

function extractHttpStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) {
    return undefined;
  }
  const e = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  if (typeof e.status === "number") return e.status;
  if (typeof e.statusCode === "number") return e.statusCode;
  if (typeof e.code === "number") return e.code;
  return undefined;
}

function extractRetryAfterMs(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) {
    return undefined;
  }
  const headers = (err as { response?: { headers?: Record<string, string | undefined> } }).response
    ?.headers;
  const raw = headers?.["retry-after"] ?? headers?.["Retry-After"];
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_GEMINI_TTS_RETRY_DELAY_MS);
  }
  return undefined;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (err instanceof Error && err.name === "AbortError") {
    return true;
  }
  if (err instanceof Error && /timed?\s*out/i.test(err.message)) {
    return true;
  }
  return false;
}

function classifyProviderError(err: unknown): {
  readonly mapped: Error;
  readonly retryable: boolean;
  readonly retryDelayMs: number;
} {
  if (
    err instanceof ValidationError ||
    err instanceof RateLimitedError ||
    err instanceof ModelUnavailableError
  ) {
    return { mapped: err, retryable: false, retryDelayMs: 0 };
  }

  const status = extractHttpStatus(err);
  if (isAbortOrTimeoutError(err)) {
    return {
      mapped: new ModelUnavailableError("Voice synthesis request timed out."),
      retryable: false,
      retryDelayMs: 0,
    };
  }
  if (status === 429) {
    return {
      mapped: new RateLimitedError("Voice synthesis quota exceeded. Please try again later."),
      retryable: false,
      retryDelayMs: 0,
    };
  }
  if (status === 400) {
    return {
      mapped: new ValidationError("Voice synthesis request was rejected as invalid."),
      retryable: false,
      retryDelayMs: 0,
    };
  }
  if (status === 401 || status === 403) {
    return {
      mapped: new ModelUnavailableError("Voice provider authentication failed."),
      retryable: false,
      retryDelayMs: 0,
    };
  }

  const retryDelayMs = extractRetryAfterMs(err) ?? 250;
  const isTransient = status === 502 || status === 503 || status === 504 || status === undefined;
  return {
    mapped: new ModelUnavailableError("Voice synthesis service is temporarily unavailable."),
    retryable: isTransient,
    retryDelayMs,
  };
}

function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ModelUnavailableError("Voice synthesis request was cancelled."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ModelUnavailableError("Voice synthesis request was cancelled."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function runWithTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  callerSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onCallerAbort = () => controller.abort();
  if (callerSignal?.aborted) {
    clearTimeout(timer);
    throw new ModelUnavailableError("Voice synthesis request was cancelled.");
  }
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });

  try {
    return await Promise.race([
      work(controller.signal),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => {
            reject(
              new ModelUnavailableError(
                timedOut
                  ? "Voice synthesis request timed out."
                  : "Voice synthesis request was cancelled.",
              ),
            );
          },
          { once: true },
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

export interface GeminiTtsInlinePart {
  readonly inlineData?: {
    readonly data?: string;
    readonly mimeType?: string;
  };
}

export interface GeminiTtsResponseLike {
  readonly candidates?: ReadonlyArray<{
    readonly content?: {
      readonly parts?: ReadonlyArray<GeminiTtsInlinePart>;
    };
  }>;
}

export interface SynthesizeGeminiSpeechOptions {
  readonly apiKey: string;
  readonly model: string;
  readonly text: string;
  readonly bcp47?: "en-IN" | "hi-IN" | "mr-IN";
  readonly voiceName?: string | null;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  /** Optional seam for deterministic offline tests without hitting Gemini. */
  readonly generateContentFn?: (
    params: {
      readonly model: string;
      readonly config: Record<string, unknown>;
      readonly contents: ReadonlyArray<{
        readonly role: string;
        readonly parts: ReadonlyArray<{ readonly text: string }>;
      }>;
    },
    signal: AbortSignal,
  ) => Promise<GeminiTtsResponseLike>;
}

export async function synthesizeGeminiSpeech(
  options: SynthesizeGeminiSpeechOptions,
): Promise<SpeechSynthesisResult> {
  const voiceName = resolveGeminiTtsVoiceName(options.voiceName);
  const timeoutMs = options.timeoutMs ?? DEFAULT_GEMINI_TTS_TIMEOUT_MS;

  const speechConfig: Record<string, unknown> = {
    voiceConfig: {
      prebuiltVoiceConfig: { voiceName },
    },
  };
  if (options.bcp47 !== undefined) {
    speechConfig.languageCode = options.bcp47;
  }

  const requestConfig: Record<string, unknown> = {
    responseModalities: ["AUDIO"],
    speechConfig,
  };

  const invokeProvider = async (signal: AbortSignal): Promise<GeminiTtsResponseLike> => {
    const payload = {
      model: options.model,
      config: requestConfig,
      contents: [{ role: "user", parts: [{ text: options.text }] }],
    };

    if (options.generateContentFn) {
      return options.generateContentFn(payload, signal);
    }

    const ai = new GoogleGenAI({
      apiKey: options.apiKey,
      httpOptions: { apiVersion: "v1beta" },
    });
    return ai.models.generateContent({
      model: payload.model,
      config: {
        ...payload.config,
        abortSignal: signal,
      } as never,
      contents: payload.contents as never,
    });
  };

  let response: GeminiTtsResponseLike | undefined;
  const maxAttempts = 2; // 1 initial attempt + at most 1 bounded retry on transient errors

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      response = await runWithTimeout(invokeProvider, timeoutMs, options.signal);
      break;
    } catch (err) {
      const classified = classifyProviderError(err);
      if (!classified.retryable || attempt >= maxAttempts) {
        throw classified.mapped;
      }
      await delayWithSignal(classified.retryDelayMs, options.signal);
    }
  }

  const parts = response?.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const inlineData = audioPart?.inlineData;
  if (!inlineData?.data) {
    throw new ModelUnavailableError("Voice synthesis did not return audio output.");
  }

  const mime = (inlineData.mimeType ?? "").trim().toLowerCase();
  const baseMime = mime.split(";")[0]?.trim() ?? "";
  if (baseMime !== "" && !ALLOWED_AUDIO_MIME_PREFIXES.some((allowed) => baseMime === allowed)) {
    throw new ModelUnavailableError("Voice synthesis returned an unsupported audio format.");
  }

  const rawAudio = Buffer.from(inlineData.data, "base64");
  if (rawAudio.length === 0) {
    throw new ModelUnavailableError("Voice synthesis returned empty audio output.");
  }
  if (rawAudio.length > MAX_GEMINI_TTS_AUDIO_BYTES) {
    throw new ModelUnavailableError("Voice synthesis audio output exceeded maximum allowed size.");
  }

  const isPcm = baseMime === "" || baseMime === "audio/l16" || baseMime === "audio/pcm";
  const sampleRate = isPcm ? parseSampleRateFromMime(mime) : DEFAULT_PCM_SAMPLE_RATE;
  const outBytes = isPcm ? buildWavFromPcm16(rawAudio, sampleRate, 1) : rawAudio;
  const contentType = isPcm ? "audio/wav" : baseMime;

  return {
    audioBytes: new Uint8Array(outBytes),
    contentType,
  };
}
