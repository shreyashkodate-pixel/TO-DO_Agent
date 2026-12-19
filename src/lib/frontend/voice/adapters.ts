import { buildApiRequestHeaders } from "@/lib/frontend/api-client";
import type {
  MicPermissionState,
  RecognitionCallbacks,
  SpeechRecognitionAdapter,
  SpeechSynthesisAdapter,
  SynthesisCallbacks,
} from "./types";

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
  readonly message?: string;
}

interface WebSpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => WebSpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function splitIntoSentences(text: string): readonly string[] {
  const normalized = text.trim();
  if (!normalized) {
    return [];
  }
  // Split cleanly on English sentences or Devanagari danda (।)
  const parts = normalized
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [normalized];
}

/**
 * Browser Web Speech API recognition adapter. Provider-agnostic interface so OD-010 external STT
 * providers can plug in cleanly without rewriting voice UI components.
 */
export class BrowserSpeechRecognitionAdapter implements SpeechRecognitionAdapter {
  readonly kind = "browser-web-speech" as const;
  private activeInstance: WebSpeechRecognitionInstance | null = null;

  get isSupported(): boolean {
    return getSpeechRecognitionCtor() !== null;
  }

  async checkPermission(): Promise<MicPermissionState> {
    if (!this.isSupported) {
      return "unsupported";
    }
    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      try {
        const status = await navigator.permissions.query({
          name: "microphone" as PermissionName,
        });
        if (status.state === "granted") return "granted";
        if (status.state === "denied") return "denied";
        return "unknown";
      } catch {
        return "unknown";
      }
    }
    return "unknown";
  }

  async start(options: {
    readonly lang: string;
    readonly callbacks: RecognitionCallbacks;
  }): Promise<void> {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      options.callbacks.onError?.(
        "unsupported",
        "Speech recognition is not supported in this browser. Use text input below.",
      );
      return;
    }

    this.abort();
    const recognition = new Ctor();
    recognition.lang = options.lang;
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) {
          finalChunk += `${transcript} `;
        } else {
          interim += transcript;
        }
      }
      if (interim.trim()) {
        options.callbacks.onInterimTranscript?.(interim.trim());
      }
      if (finalChunk.trim()) {
        options.callbacks.onFinalTranscript?.(finalChunk.trim());
      }
    };

    recognition.onerror = (event) => {
      const code = event.error ?? "speech-error";
      const message =
        code === "not-allowed" || code === "service-not-allowed"
          ? "Microphone permission was denied. Enable microphone access or type your request."
          : code === "no-speech"
            ? "No speech was detected. Try speaking again or edit the prompt directly."
            : `Voice capture failed (${code}).`;
      options.callbacks.onError?.(code, message);
    };

    recognition.onend = () => {
      if (this.activeInstance === recognition) {
        this.activeInstance = null;
      }
      options.callbacks.onEnd?.();
    };

    this.activeInstance = recognition;
    recognition.start();
  }

  stop(): void {
    this.activeInstance?.stop();
  }

  abort(): void {
    if (this.activeInstance) {
      try {
        this.activeInstance.abort();
      } catch {
        // Ignore already-stopped recognition error
      }
      this.activeInstance = null;
    }
  }
}

/**
 * Browser `window.speechSynthesis` adapter selecting best-matching `hi-IN` / `mr-IN` / `en-IN`
 * system voice with sentence-by-sentence playback events and clean fallback.
 */
export class BrowserSpeechSynthesisAdapter implements SpeechSynthesisAdapter {
  readonly kind = "browser-web-speech" as const;
  private cancelled = false;
  private currentSentenceIndex = 0;

  get isSupported(): boolean {
    return (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    );
  }

  private pickVoice(bcp47: string): SpeechSynthesisVoice | null {
    if (!this.isSupported) return null;
    const voices = window.speechSynthesis.getVoices();
    const lowerTarget = bcp47.toLowerCase();
    const basePrefix = lowerTarget.split("-")[0] ?? "en";

    return (
      voices.find((v) => v.lang.toLowerCase() === lowerTarget) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(basePrefix)) ??
      null
    );
  }

  speak(options: {
    readonly text: string;
    readonly sentences: readonly string[];
    readonly bcp47: string;
    readonly rate: number;
    readonly volume?: number;
    readonly voiceName?: string | null;
    readonly callbacks: SynthesisCallbacks;
  }): void {
    if (!this.isSupported) {
      options.callbacks.onError?.("Browser speech synthesis is unavailable on this device.");
      return;
    }

    this.stop();
    this.cancelled = false;
    this.currentSentenceIndex = 0;

    const sentences =
      options.sentences.length > 0 ? options.sentences : splitIntoSentences(options.text);
    const allVoices = this.isSupported ? window.speechSynthesis.getVoices() : [];
    const namedVoice = options.voiceName
      ? allVoices.find((v) => v.name === options.voiceName)
      : undefined;
    const chosenVoice = namedVoice ?? this.pickVoice(options.bcp47);

    const speakNext = (index: number) => {
      if (this.cancelled || index >= sentences.length) {
        if (!this.cancelled) {
          options.callbacks.onEnd?.();
        }
        return;
      }

      this.currentSentenceIndex = index;
      const sentence = sentences[index] ?? "";
      const utterance = new SpeechSynthesisUtterance(sentence);
      utterance.lang = options.bcp47;
      utterance.rate = options.rate;
      if (typeof options.volume === "number") {
        utterance.volume = Math.min(1, Math.max(0, options.volume));
      }
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }

      utterance.onstart = () => {
        if (index === 0) {
          options.callbacks.onStart?.();
        }
        options.callbacks.onSentenceIndex?.(this.currentSentenceIndex);
      };

      utterance.onpause = () => options.callbacks.onPause?.();
      utterance.onresume = () => options.callbacks.onResume?.();
      utterance.onerror = () => {
        if (!this.cancelled) {
          options.callbacks.onError?.("Audio playback interrupted.");
        }
      };
      utterance.onend = () => {
        if (!this.cancelled) {
          speakNext(index + 1);
        }
      };

      window.speechSynthesis.speak(utterance);
    };

    speakNext(0);
  }

  pause(): void {
    if (this.isSupported) {
      window.speechSynthesis.pause();
    }
  }

  resume(): void {
    if (this.isSupported) {
      window.speechSynthesis.resume();
    }
  }

  stop(): void {
    this.cancelled = true;
    if (this.isSupported) {
      window.speechSynthesis.cancel();
    }
  }
}

const TTS_CLIENT_TIMEOUT_MS = 20_000;
const TTS_MAX_TEXT_LENGTH = 1_500;

/**
 * Truncates text cleanly on a sentence or word boundary without splitting Unicode code points
 * or Devanagari grapheme sequences unnecessarily.
 */
export function truncateTtsTextAtBoundary(text: string, maxChars = TTS_MAX_TEXT_LENGTH): string {
  const normalized = text.trim();
  if (normalized.length <= maxChars) {
    return normalized;
  }
  const sliced = normalized.slice(0, maxChars);
  const sentenceBreak = Math.max(
    sliced.lastIndexOf(". "),
    sliced.lastIndexOf("! "),
    sliced.lastIndexOf("? "),
    sliced.lastIndexOf("। "),
  );
  if (sentenceBreak > maxChars * 0.5) {
    return sliced.slice(0, sentenceBreak + 1).trim();
  }
  const wordBreak = sliced.lastIndexOf(" ");
  if (wordBreak > maxChars * 0.5) {
    return sliced.slice(0, wordBreak).trim();
  }
  return Array.from(normalized).slice(0, maxChars).join("").trim();
}

/**
 * Gemini neural TTS adapter backed by POST /api/voice/tts.
 * Surfaces 400/401/429 errors via `onError` and falls back to BrowserSpeechSynthesisAdapter
 * only on 503/offline/network/unsupported unavailability.
 */
export class GeminiSpeechSynthesisAdapter implements SpeechSynthesisAdapter {
  readonly kind = "gemini-tts" as const;
  private readonly fallback = new BrowserSpeechSynthesisAdapter();
  private activeAudio: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private activeAbort: AbortController | null = null;
  private cancelled = false;

  get isSupported(): boolean {
    return typeof window !== "undefined" && typeof Audio !== "undefined";
  }

  speak(options: {
    readonly text: string;
    readonly sentences: readonly string[];
    readonly bcp47: string;
    readonly rate: number;
    readonly volume?: number;
    readonly voiceName?: string | null;
    readonly callbacks: SynthesisCallbacks;
  }): void {
    if (!this.isSupported) {
      this.fallback.speak(options);
      return;
    }

    this.stop();
    this.cancelled = false;
    const controller = new AbortController();
    this.activeAbort = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, TTS_CLIENT_TIMEOUT_MS);

    const body: Record<string, unknown> = {
      text: truncateTtsTextAtBoundary(options.text),
      bcp47: options.bcp47,
    };
    if (options.voiceName && options.voiceName.trim().length > 0) {
      body.voiceName = options.voiceName.trim();
    }

    void fetch("/api/voice/tts", {
      method: "POST",
      headers: buildApiRequestHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          let serverMsg = "";
          try {
            const errJson = (await res.json()) as { error?: { message?: string } };
            serverMsg = errJson.error?.message ?? "";
          } catch {
            serverMsg = "";
          }
          if (res.status === 400 || res.status === 401 || res.status === 429) {
            const err = new Error(
              serverMsg ||
                (res.status === 429
                  ? "Voice synthesis rate limit exceeded. Please wait and try again."
                  : res.status === 401
                    ? "Authentication is required to use neural voice synthesis."
                    : "Invalid voice synthesis request."),
            ) as Error & { nonFallback?: boolean };
            err.nonFallback = true;
            throw err;
          }
          throw new Error(`Gemini TTS HTTP ${res.status}`);
        }
        const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
        if (!contentType.startsWith("audio/")) {
          throw new Error("Voice synthesis returned an invalid content type.");
        }
        const blob = await res.blob();
        if (blob.size === 0) {
          throw new Error("Voice synthesis returned empty audio.");
        }
        return blob;
      })
      .then((blob) => {
        clearTimeout(timeoutId);
        if (this.cancelled || controller.signal.aborted) {
          return;
        }
        const url = URL.createObjectURL(blob);
        this.activeObjectUrl = url;
        const audio = new Audio(url);
        audio.playbackRate = options.rate;
        if (typeof options.volume === "number") {
          audio.volume = Math.min(1, Math.max(0, options.volume));
        }
        this.activeAudio = audio;

        audio.onplay = () => {
          options.callbacks.onStart?.();
          options.callbacks.onSentenceIndex?.(0);
        };
        audio.onpause = () => {
          if (!this.cancelled && !audio.ended) {
            options.callbacks.onPause?.();
          }
        };
        audio.onended = () => {
          if (!this.cancelled) {
            this.cleanupAudio();
            options.callbacks.onEnd?.();
          }
        };
        audio.onerror = () => {
          if (!this.cancelled) {
            this.cleanupAudio();
            this.fallback.speak(options);
          }
        };

        return audio.play();
      })
      .catch((err: unknown) => {
        clearTimeout(timeoutId);
        if (this.cancelled) {
          return;
        }
        if ((err as { nonFallback?: boolean } | null)?.nonFallback === true) {
          this.cleanupAudio();
          options.callbacks.onError?.(
            err instanceof Error ? err.message : "Voice synthesis request failed.",
          );
          return;
        }
        if (timedOut || !controller.signal.aborted) {
          this.cleanupAudio();
          this.fallback.speak(options);
        }
      });
  }

  pause(): void {
    if (this.activeAudio && !this.activeAudio.paused) {
      this.activeAudio.pause();
    } else {
      this.fallback.pause();
    }
  }

  resume(): void {
    if (this.activeAudio && this.activeAudio.paused) {
      void this.activeAudio.play();
    } else {
      this.fallback.resume();
    }
  }

  stop(): void {
    this.cancelled = true;
    this.activeAbort?.abort();
    this.activeAbort = null;
    this.cleanupAudio();
    this.fallback.stop();
  }

  private cleanupAudio(): void {
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio.src = "";
      this.activeAudio = null;
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }
}

/**
 * Deterministic test adapter used in Vitest integration suites when browser audio hardware or
 * OD-010 external neural voice providers are unavailable.
 */
export class MockVoiceAdapter implements SpeechRecognitionAdapter, SpeechSynthesisAdapter {
  readonly kind = "mock" as const;
  readonly isSupported = true;
  permissionState: MicPermissionState = "granted";
  scriptedTranscript = "Kal subah 9 baje team standup add karo";
  lastStartedLang: string | null = null;
  lastSpokenOptions: {
    readonly bcp47: string;
    readonly rate: number;
    readonly text: string;
  } | null = null;

  private recognitionCallbacks: RecognitionCallbacks | null = null;
  private synthesisCallbacks: SynthesisCallbacks | null = null;

  async checkPermission(): Promise<MicPermissionState> {
    return this.permissionState;
  }

  async start(options: {
    readonly lang: string;
    readonly callbacks: RecognitionCallbacks;
  }): Promise<void> {
    this.lastStartedLang = options.lang;
    this.recognitionCallbacks = options.callbacks;
    if (this.permissionState === "denied") {
      options.callbacks.onError?.("not-allowed", "Microphone permission denied.");
      return;
    }
    options.callbacks.onInterimTranscript?.(this.scriptedTranscript.slice(0, 12));
  }

  stop(): void {
    if (this.recognitionCallbacks) {
      this.recognitionCallbacks.onFinalTranscript?.(this.scriptedTranscript);
      this.recognitionCallbacks.onEnd?.();
    }
  }

  abort(): void {
    this.recognitionCallbacks?.onEnd?.();
  }

  speak(options: {
    readonly text: string;
    readonly sentences: readonly string[];
    readonly bcp47: string;
    readonly rate: number;
    readonly volume?: number;
    readonly voiceName?: string | null;
    readonly callbacks: SynthesisCallbacks;
  }): void {
    this.lastSpokenOptions = {
      bcp47: options.bcp47,
      rate: options.rate,
      text: options.text,
    };
    this.synthesisCallbacks = options.callbacks;
    options.callbacks.onStart?.();
    options.callbacks.onSentenceIndex?.(0);
  }

  pause(): void {
    this.synthesisCallbacks?.onPause?.();
  }

  resume(): void {
    this.synthesisCallbacks?.onResume?.();
  }

  stopSpeech(): void {
    this.synthesisCallbacks?.onEnd?.();
  }
}

// Ensure MockVoiceAdapter satisfies both interfaces cleanly without method name collision
export function createMockSpeechAdapters(mock = new MockVoiceAdapter()): {
  readonly recognition: SpeechRecognitionAdapter;
  readonly synthesis: SpeechSynthesisAdapter;
  readonly controller: MockVoiceAdapter;
} {
  return {
    recognition: mock,
    synthesis: {
      kind: "mock",
      isSupported: true,
      speak: (opts) => mock.speak(opts),
      pause: () => mock.pause(),
      resume: () => mock.resume(),
      stop: () => mock.stopSpeech(),
    },
    controller: mock,
  };
}
