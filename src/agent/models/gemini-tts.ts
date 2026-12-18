import { GoogleGenAI } from "@google/genai";
import { ModelUnavailableError } from "@/infrastructure/errors";

function buildWavFromPcm16(pcmBytes: Buffer, sampleRate = 24000, channels = 1): Buffer {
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

export async function synthesizeGeminiSpeech(options: {
  readonly apiKey: string;
  readonly model: string;
  readonly text: string;
}): Promise<{ readonly audioBytes: Uint8Array; readonly contentType: string }> {
  const ai = new GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { apiVersion: "v1beta" },
  });
  const response = await ai.models.generateContent({
    model: options.model,
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: "Kore" },
        },
      },
    },
    contents: [{ role: "user", parts: [{ text: options.text }] }],
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const inlineData = audioPart?.inlineData;
  if (!inlineData?.data) {
    throw new ModelUnavailableError("Gemini TTS did not return audio output.");
  }

  const rawAudio = Buffer.from(inlineData.data, "base64");
  const mime = (inlineData.mimeType ?? "").toLowerCase();
  const isPcm = mime.includes("l16") || mime.includes("pcm") || mime === "";
  const outBytes = isPcm ? buildWavFromPcm16(rawAudio) : rawAudio;
  const contentType = isPcm ? "audio/wav" : (inlineData.mimeType ?? "audio/wav");

  return {
    audioBytes: new Uint8Array(outBytes),
    contentType,
  };
}
