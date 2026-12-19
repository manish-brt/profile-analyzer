// Smart mode only: ask Gemini for yes/no photo-technique labels. Never appearance.
// The photo is held in memory for this request only; it is never written or logged.

import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { GeminiLabels } from '../shared/types.js';
import { LABEL_KEYS } from '../shared/types.js';

// Comma-separated; the next model is tried when one is busy (503), rate-limited (429) or missing (404).
const MODELS = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite,gemini-3.5-flash').split(',').map((m) => m.trim()).filter(Boolean);
export const geminiModels = () => MODELS.join(', ');
const TIMEOUT_MS = 12_000;

export const geminiAvailable = () => Boolean(process.env.GEMINI_API_KEY);

const PROMPT = `You check dating profile photos for photo technique problems.
For each label, say if it is present and how confident you are (0-1).
Labels: sunglasses (worn on the face), faceCovered (mask, hand, object or deep hat shadow over the face),
mirrorSelfie, carSelfie, heavyFilter (beauty filter / heavy smoothing), screenshot (photo of a screen or screenshot),
aiLooking (AI-generated or cartoon), illustration (drawing, logo or artwork, not a photo).
Also give faceCount and unsafe (nudity, sexual content, graphic violence, weapons, drugs or hate symbols).
Never judge or describe the person's looks, age, gender, ethnicity, skin, body or attractiveness.`;

const label = { type: Type.OBJECT, properties: { present: { type: Type.BOOLEAN }, confidence: { type: Type.NUMBER } }, required: ['present', 'confidence'] };

const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    faceCount: { type: Type.INTEGER },
    unsafe: { type: Type.BOOLEAN },
    labels: { type: Type.OBJECT, properties: Object.fromEntries(LABEL_KEYS.map((k) => [k, label])), required: [...LABEL_KEYS] },
  },
  required: ['faceCount', 'unsafe', 'labels'],
};

/** The model's JSON is untrusted: return it only if every field has the right type and range, else null (= Private result). */
export function parseLabels(text: string | undefined): GeminiLabels | null {
  try {
    const g = JSON.parse(text ?? '') as GeminiLabels;
    const ok = typeof g?.faceCount === 'number' && Number.isFinite(g.faceCount) && typeof g.unsafe === 'boolean' && !!g.labels
      && LABEL_KEYS.every((k) => typeof g.labels[k]?.present === 'boolean' && typeof g.labels[k]?.confidence === 'number' && g.labels[k].confidence >= 0 && g.labels[k].confidence <= 1);
    return ok ? g : null;
  } catch {
    return null;
  }
}

/** Busy (503), rate-limited (429) or missing (404): worth trying the next model. Status first; error text as a backup. */
export function tryNextModel(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number') return [503, 429, 404].includes(status);
  return /"code":\s*(503|429|404)\b/.test(String((err as Error)?.message ?? ''));
}

/** Returns null on any error or timeout; the caller falls back to the Private result. */
export async function geminiLabels(imageBase64: string): Promise<GeminiLabels | null> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    for (const model of MODELS) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: imageBase64 } }, { text: PROMPT }] }],
          config: { responseMimeType: 'application/json', responseSchema: SCHEMA, abortSignal: controller.signal, temperature: 0,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }, // yes/no labels need no reasoning; keeps it under the timeout
        });
        const parsed = parseLabels(res.text);
        if (!parsed) console.warn(`Gemini ${model} gave a malformed answer`);
        return parsed;
      } catch (err) {
        console.warn(`Gemini ${model} failed:`, String((err as Error).message).slice(0, 160)); // message only, never the image
        if (controller.signal.aborted || !tryNextModel(err)) return null;
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}
