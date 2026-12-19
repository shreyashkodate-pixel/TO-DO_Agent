// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceInputBar } from "@/components/voice/voice-input-bar";
import { VoicePlaybackControls } from "@/components/voice/voice-playback-controls";
import { VoiceSettingsForm } from "@/components/voice/voice-settings-form";
import {
  BrowserSpeechRecognitionAdapter,
  BrowserSpeechSynthesisAdapter,
  createMockSpeechAdapters,
  GeminiSpeechSynthesisAdapter,
  truncateTtsTextAtBoundary,
} from "@/lib/frontend/voice/adapters";
import {
  detectLanguageAndCodeSwitching,
  resolveOutputSpeechLocale,
} from "@/lib/frontend/voice/language-detector";
import { VoiceProvider } from "@/lib/frontend/voice/preferences";
import { DEFAULT_VOICE_PREFERENCES } from "@/lib/frontend/voice/types";

describe("Phase 3D Complete Voice Experience", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("defaults autoSend to false and detects English, Hindi, Marathi, Hinglish, and Minglish", () => {
    expect(DEFAULT_VOICE_PREFERENCES.autoSend).toBe(false);
    expect(DEFAULT_VOICE_PREFERENCES.autoSpeakResponses).toBe(false);

    expect(detectLanguageAndCodeSwitching("Review quarterly deliverables").language).toBe("en");
    expect(detectLanguageAndCodeSwitching("कल सुबह 9 बजे मीटिंग है").language).toBe("hi");
    expect(detectLanguageAndCodeSwitching("उद्या सकाळी मीटिंग आहे मला सांग").language).toBe("mr");
    expect(detectLanguageAndCodeSwitching("Kal subah standup add karna hai").language).toBe(
      "hinglish",
    );
    expect(detectLanguageAndCodeSwitching("Udya mala design review karaycha ahe").language).toBe(
      "minglish",
    );
    // Mixed Devanagari + English code-switching
    expect(detectLanguageAndCodeSwitching("कल Q4 budget review add करो").language).toBe("hinglish");
    expect(detectLanguageAndCodeSwitching("उद्या client demo आहे please check").language).toBe(
      "minglish",
    );

    expect(
      resolveOutputSpeechLocale({
        outputSetting: "match-input",
        detectedInputLanguage: "minglish",
        responseText: "Task updated successfully.",
      }).bcp47,
    ).toBe("mr-IN");

    expect(
      resolveOutputSpeechLocale({
        outputSetting: "hi",
        detectedInputLanguage: "en",
        responseText: "Task updated.",
      }).bcp47,
    ).toBe("hi-IN");
  });

  it("handles voice recording, editable transcript review without auto-send, and explicit send", async () => {
    const { recognition, synthesis, controller } = createMockSpeechAdapters();
    controller.scriptedTranscript = "Kal subah 9 baje team standup add karo";
    const onInsert = vi.fn();
    const onSend = vi.fn();

    render(
      <VoiceProvider recognitionAdapter={recognition} synthesisAdapter={synthesis}>
        <VoiceInputBar onTranscriptReady={onInsert} onSendTranscript={onSend} />
      </VoiceProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /start voice input/i }));
    expect(await screen.findByText(/listening…/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /stop recording/i }));

    const transcriptBox = await screen.findByLabelText(/editable voice transcript/i);
    expect(transcriptBox).toHaveValue("Kal subah 9 baje team standup add karo");
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.change(transcriptBox, {
      target: { value: "Kal subah 10 baje team standup add karo" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send transcript/i }));

    expect(onSend).toHaveBeenCalledWith("Kal subah 10 baje team standup add karo");
  });

  it("surfaces microphone permission denial with retry and text fallback", async () => {
    const { recognition, synthesis, controller } = createMockSpeechAdapters();
    controller.permissionState = "denied";

    render(
      <VoiceProvider recognitionAdapter={recognition} synthesisAdapter={synthesis}>
        <VoiceInputBar onTranscriptReady={vi.fn()} />
      </VoiceProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /start voice input/i }));
    expect(await screen.findByText(/microphone access is blocked/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry voice input/i })).toBeInTheDocument();
  });

  it("supports play, pause, resume, replay, stop, and sentence highlighting on voice output", async () => {
    const { recognition, synthesis, controller } = createMockSpeechAdapters();

    render(
      <VoiceProvider recognitionAdapter={recognition} synthesisAdapter={synthesis}>
        <VoicePlaybackControls text="First task added. Next review at 4pm." />
      </VoiceProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /listen to response/i }));

    await waitFor(() => {
      expect(screen.getByText(/Speaking \(1\/2\): First task added\./i)).toBeInTheDocument();
    });
    expect(controller.lastSpokenOptions?.bcp47).toBe("en-IN");

    fireEvent.click(screen.getByRole("button", { name: /pause playback/i }));
    expect(await screen.findByRole("button", { name: /resume playback/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /resume playback/i }));
    expect(await screen.findByRole("button", { name: /replay playback/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /stop playback/i }));
    expect(await screen.findByRole("button", { name: /listen to response/i })).toBeInTheDocument();
  });

  it("handles browser Web Speech unavailability gracefully for both STT and TTS", async () => {
    const browserStt = new BrowserSpeechRecognitionAdapter();
    const browserTts = new BrowserSpeechSynthesisAdapter();
    expect(browserStt.isSupported).toBe(false);
    expect(browserTts.isSupported).toBe(false);

    render(
      <VoiceProvider recognitionAdapter={browserStt} synthesisAdapter={browserTts}>
        <VoiceInputBar onTranscriptReady={vi.fn()} />
        <VoicePlaybackControls text="Fallback text answer." />
      </VoiceProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /start voice input/i }));
    expect(
      await screen.findByText(/voice dictation is unavailable in this browser/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /listen to response/i }));
    expect(
      await screen.findByText(/speech synthesis is unavailable in this browser/i),
    ).toBeInTheDocument();
  });

  it("renders playback progressbar and volume/voice selection controls in VoiceSettingsForm", async () => {
    const { recognition, synthesis } = createMockSpeechAdapters();

    render(
      <VoiceProvider recognitionAdapter={recognition} synthesisAdapter={synthesis}>
        <VoiceSettingsForm idPrefix="test-voice" />
        <VoicePlaybackControls text="First sentence. Second sentence." />
      </VoiceProvider>,
    );

    const volumeSlider = screen.getByLabelText(/playback volume/i);
    expect(volumeSlider).toHaveValue("1");
    fireEvent.change(volumeSlider, { target: { value: "0.6" } });
    expect(screen.getByText("60%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /listen to response/i }));
    const progress = await screen.findByRole("progressbar", { name: /voice playback progress/i });
    expect(progress).toHaveAttribute("aria-valuenow", "1");
    expect(progress).toHaveAttribute("aria-valuemax", "2");
  });

  it("truncates TTS text safely on sentence/word boundaries", () => {
    const devanagari = `${"उद्या सकाळी मीटिंग आहे. ".repeat(80)}`;
    const truncated = truncateTtsTextAtBoundary(devanagari, 120);
    expect(truncated.length).toBeLessThanOrEqual(120);
    expect(truncated.endsWith(".")).toBe(true);
  });

  it("surfaces 429 errors via onError instead of silently falling back in GeminiSpeechSynthesisAdapter", async () => {
    const originalAudio = globalThis.Audio;
    (globalThis as unknown as { Audio: unknown }).Audio = class MockAudio {};
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Quota exceeded." } }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const adapter = new GeminiSpeechSynthesisAdapter();
    const onError = vi.fn();
    adapter.speak({
      text: "Hello Karya",
      sentences: ["Hello Karya"],
      bcp47: "en-IN",
      rate: 1.0,
      voiceName: "Zephyr",
      callbacks: { onError },
    });

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith("Quota exceeded.");
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/voice/tts",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ text: "Hello Karya", bcp47: "en-IN", voiceName: "Zephyr" }),
      }),
    );
    (globalThis as unknown as { Audio: unknown }).Audio = originalAudio;
  });
});
