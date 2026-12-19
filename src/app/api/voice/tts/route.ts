import { z } from "zod";
import {
  synthesizeGeminiSpeech,
  synthesizeMockSpeech,
} from "@/agent/orchestrator/default-orchestrator";
import { parseJsonRequestBody, withAuthenticatedApi } from "@/app/api/_lib/route-handler";
import { DEFAULT_GEMINI_TTS_MODEL } from "@/infrastructure/env";
import { ModelUnavailableError, ValidationError } from "@/infrastructure/errors";

const ttsRequestSchema = z.strictObject({
  text: z.string().trim().min(1, "text must not be empty.").max(1500, "text exceeds 1500 chars."),
  bcp47: z.enum(["en-IN", "hi-IN", "mr-IN"]).optional(),
  voiceName: z.string().trim().min(1).max(64).nullable().optional(),
});

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime }) => {
    const rawBody = await parseJsonRequestBody(request);
    const parsed = ttsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((issue) => issue.message).join(" ");
      throw new ValidationError(msg || "Invalid TTS request payload.");
    }

    // Strict mock-mode separation: never invoke live Gemini TTS when AI_MODE === "mock"
    if (runtime.env.aiMode === "mock") {
      const mockAudio = synthesizeMockSpeech();
      return new Response(new Uint8Array(mockAudio.audioBytes), {
        status: 200,
        headers: {
          "Content-Type": mockAudio.contentType,
          "Cache-Control": "no-store",
          "X-Karya-TTS-Mode": "mock",
        },
      });
    }

    const apiKey = runtime.env.geminiApiKey;
    if (!apiKey) {
      throw new ModelUnavailableError("Voice synthesis provider is not configured.");
    }

    const result = await synthesizeGeminiSpeech({
      apiKey,
      model: runtime.env.geminiTtsModel ?? DEFAULT_GEMINI_TTS_MODEL,
      text: parsed.data.text,
      bcp47: parsed.data.bcp47,
      voiceName: parsed.data.voiceName,
      signal: request.signal,
    });

    return new Response(new Uint8Array(result.audioBytes), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": "no-store",
        "X-Karya-TTS-Mode": "gemini",
      },
    });
  });
}
