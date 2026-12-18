export type VoiceLanguageTag = "en" | "hi" | "mr" | "hinglish" | "minglish";
export type VoiceInputLanguageSetting = "auto" | VoiceLanguageTag;
export type VoiceOutputLanguageSetting = "match-input" | VoiceLanguageTag;

export interface DetectedLanguageResult {
  readonly language: VoiceLanguageTag;
  readonly bcp47: "en-IN" | "hi-IN" | "mr-IN";
  readonly confidence: number;
}

export interface VoicePreferences {
  readonly inputLanguage: VoiceInputLanguageSetting;
  readonly outputLanguageMode: VoiceOutputLanguageSetting;
  readonly autoSend: boolean;
  readonly autoSpeakResponses: boolean;
  readonly speechRate: number;
  readonly volume: number;
  readonly voiceName: string | null;
}

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  inputLanguage: "auto",
  outputLanguageMode: "match-input",
  autoSend: false,
  autoSpeakResponses: false,
  speechRate: 1.0,
  volume: 1.0,
  voiceName: null,
};

export type MicPermissionState = "unknown" | "granted" | "denied" | "unsupported";
export type RecordingLifecycleState = "idle" | "requesting" | "listening" | "stopped" | "error";
export type PlaybackLifecycleState = "idle" | "loading" | "playing" | "paused" | "error";

export interface RecognitionCallbacks {
  readonly onInterimTranscript?: (text: string) => void;
  readonly onFinalTranscript?: (text: string) => void;
  readonly onEnd?: () => void;
  readonly onError?: (code: string, message: string) => void;
}

export interface SpeechRecognitionAdapter {
  readonly kind: "browser-web-speech" | "mock";
  readonly isSupported: boolean;
  checkPermission(): Promise<MicPermissionState>;
  start(options: {
    readonly lang: string;
    readonly callbacks: RecognitionCallbacks;
  }): Promise<void>;
  stop(): void;
  abort(): void;
}

export interface SynthesisCallbacks {
  readonly onStart?: () => void;
  readonly onSentenceIndex?: (index: number) => void;
  readonly onPause?: () => void;
  readonly onResume?: () => void;
  readonly onEnd?: () => void;
  readonly onError?: (message: string) => void;
}

export interface SpeechSynthesisAdapter {
  readonly kind: "browser-web-speech" | "gemini-tts" | "mock";
  readonly isSupported: boolean;
  speak(options: {
    readonly text: string;
    readonly sentences: readonly string[];
    readonly bcp47: string;
    readonly rate: number;
    readonly volume?: number;
    readonly voiceName?: string | null;
    readonly callbacks: SynthesisCallbacks;
  }): void;
  pause(): void;
  resume(): void;
  stop(): void;
}
