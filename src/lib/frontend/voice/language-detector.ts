import type {
  DetectedLanguageResult,
  VoiceInputLanguageSetting,
  VoiceLanguageTag,
  VoiceOutputLanguageSetting,
} from "./types";

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const LATIN_RE = /[A-Za-z]/;

const MARATHI_DEVANAGARI_MARKERS = [
  "आहे",
  "आहेत",
  "नाही",
  "मला",
  "तुम्ही",
  "उद्या",
  "आजच",
  "करायचं",
  "करायचे",
  "सांग",
  "ठेवा",
  "काढून",
  "झाले",
  "ण",
  "ळ",
];

const MINGLISH_ROMAN_MARKERS = [
  "ahe",
  "aahe",
  "ahet",
  "nahi",
  "naahi",
  "mala",
  "tuzya",
  "udya",
  "udhya",
  "karaycha",
  "karayche",
  "zala",
  "jhale",
  "kasa",
  "theva",
  "dakhav",
];

const HINDI_DEVANAGARI_MARKERS = [
  "है",
  "हैं",
  "नहीं",
  "मुझे",
  "मेरा",
  "मेरी",
  "करना",
  "करो",
  "कल",
  "बनाओ",
  "दिखाओ",
  "हटाओ",
  "आज",
];

const HINGLISH_ROMAN_MARKERS = [
  "hai",
  "hain",
  "nahi",
  "mujhe",
  "mera",
  "meri",
  "karna",
  "karo",
  "kal",
  "banao",
  "dikhao",
  "hatao",
  "yaar",
  "bhai",
  "abhi",
  "chahiye",
  "wala",
];

function countTokenMatches(text: string, tokens: readonly string[]): number {
  const lower = text.toLowerCase();
  const words = lower.split(/[\s,.;!?]+/).filter(Boolean);
  let score = 0;
  for (const token of tokens) {
    if (DEVANAGARI_RE.test(token)) {
      if (lower.includes(token)) score += 1;
    } else if (words.includes(token)) {
      score += 1;
    }
  }
  return score;
}

/**
 * Classifies English, Hindi, Marathi, Hinglish, and Minglish code-switched input deterministically
 * for speech recognition locale selection and adaptive voice output selection.
 */
export function detectLanguageAndCodeSwitching(text: string): DetectedLanguageResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { language: "en", bcp47: "en-IN", confidence: 0.5 };
  }

  const hasDevanagari = DEVANAGARI_RE.test(trimmed);
  const hasLatin = LATIN_RE.test(trimmed);

  const mrDevaScore = countTokenMatches(trimmed, MARATHI_DEVANAGARI_MARKERS);
  const hiDevaScore = countTokenMatches(trimmed, HINDI_DEVANAGARI_MARKERS);
  const mrRomanScore = countTokenMatches(trimmed, MINGLISH_ROMAN_MARKERS);
  const hiRomanScore = countTokenMatches(trimmed, HINGLISH_ROMAN_MARKERS);

  if (hasDevanagari) {
    const isMarathi = mrDevaScore > hiDevaScore || mrRomanScore > hiRomanScore;
    if (hasLatin) {
      return isMarathi
        ? { language: "minglish", bcp47: "mr-IN", confidence: 0.85 }
        : { language: "hinglish", bcp47: "hi-IN", confidence: 0.85 };
    }
    return isMarathi
      ? { language: "mr", bcp47: "mr-IN", confidence: 0.9 }
      : { language: "hi", bcp47: "hi-IN", confidence: 0.9 };
  }

  if (mrRomanScore > 0 && mrRomanScore >= hiRomanScore) {
    return { language: "minglish", bcp47: "mr-IN", confidence: 0.8 };
  }
  if (hiRomanScore > 0) {
    return { language: "hinglish", bcp47: "hi-IN", confidence: 0.8 };
  }

  return { language: "en", bcp47: "en-IN", confidence: 0.85 };
}

export function languageTagToBcp47(tag: VoiceLanguageTag): "en-IN" | "hi-IN" | "mr-IN" {
  switch (tag) {
    case "hi":
    case "hinglish":
      return "hi-IN";
    case "mr":
    case "minglish":
      return "mr-IN";
    case "en":
      return "en-IN";
  }
}

export function resolveRecognitionLocale(setting: VoiceInputLanguageSetting): string {
  if (setting === "auto") {
    return "en-IN";
  }
  return languageTagToBcp47(setting);
}

export function resolveOutputSpeechLocale(params: {
  readonly outputSetting: VoiceOutputLanguageSetting;
  readonly detectedInputLanguage?: VoiceLanguageTag;
  readonly responseText: string;
}): { readonly language: VoiceLanguageTag; readonly bcp47: "en-IN" | "hi-IN" | "mr-IN" } {
  if (params.outputSetting !== "match-input") {
    return {
      language: params.outputSetting,
      bcp47: languageTagToBcp47(params.outputSetting),
    };
  }
  const detectedFromResponse = detectLanguageAndCodeSwitching(params.responseText);
  if (detectedFromResponse.language !== "en") {
    return {
      language: detectedFromResponse.language,
      bcp47: detectedFromResponse.bcp47,
    };
  }
  if (params.detectedInputLanguage && params.detectedInputLanguage !== "en") {
    return {
      language: params.detectedInputLanguage,
      bcp47: languageTagToBcp47(params.detectedInputLanguage),
    };
  }
  return { language: "en", bcp47: "en-IN" };
}
