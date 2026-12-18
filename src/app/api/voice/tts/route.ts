import { z } from "zod";
import { synthesizeGeminiSpeech } from "@/agent/orchestrator/default-orchestrator";
import { parseJsonRequestBody, withAuthenticatedApi } from "@/app/api/_lib/route-handler";
import { DEFAULT_GEMINI_TTS_MODEL } from "@/infrastructure/env";
import { ModelUnavailableError, ValidationError } from "@/infrastructure/errors";

const ttsRequestSchema = z.object({
  text: z.string().trim().min(1, "text must not be empty.").max(1500, "text exceeds 1500 chars."),
  bcp47: z.enum(["en-IN", "hi-IN", "mr-IN"]).optional(),
});

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime }) => {
    const apiKey = runtime.env.geminiApiKey;
    if (!apiKey) {
      throw new ModelUnavailableError("GEMINI_API_KEY is not configured for Gemini TTS.");
    }

    const rawBody = await parseJsonRequestBody(request);
    const parsed = ttsRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((issue) => issue.message).join(" ");
      throw new ValidationError(msg || "Invalid TTS request payload.");
    }

    const result = await synthesizeGeminiSpeech({
      apiKey,
      model: runtime.env.geminiTtsModel ?? DEFAULT_GEMINI_TTS_MODEL,
      text: parsed.data.text,
    });

    return new Response(new Uint8Array(result.audioBytes), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": "no-store",
      },
    });
  });
}
