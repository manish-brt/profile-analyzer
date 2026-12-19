// CLIP zero-shot labels in a Web Worker, so the UI never freezes.
// Each label is scored against its own negative prompt: p = softmax over the pair.

import {
  AutoProcessor, AutoTokenizer, CLIPTextModelWithProjection, CLIPVisionModelWithProjection, RawImage,
  type ProgressInfo, type Tensor,
} from '@huggingface/transformers';
import type { LabelKey, Labels } from '../../shared/types';

const MODEL = 'Xenova/clip-vit-base-patch32';

const PROMPTS: Record<LabelKey, [string, string]> = {
  sunglasses: ['a person wearing dark tinted sunglasses that hide their eyes', 'a person whose eyes are clearly visible, with or without clear glasses'],
  faceCovered: ['a photo of a person whose face is covered by a mask, hand or object', 'a photo of a person with their whole face clearly visible'],
  mirrorSelfie: ['a mirror selfie of a person holding a phone', 'a photo of a person taken by someone else'],
  carSelfie: ['a selfie taken inside a car', 'a photo taken outside, not in a car'],
  heavyFilter: ['a heavily filtered, edited photo with airbrushed skin', 'a natural, unedited photo'],
  screenshot: ['a screenshot of a phone screen showing a photo', 'an original photo'],
  aiLooking: ['an AI-generated or cartoon image of a person', 'a real photograph of a person'],
  illustration: ['a drawing, illustration, painting, logo or cartoon', 'a real photograph taken with a camera'],
};
const KEYS = Object.keys(PROMPTS) as LabelKey[];

let ready: Promise<{ vision: CLIPVisionModelWithProjection; processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>; text: number[][] }> | undefined;

function load() {
  ready ??= (async () => {
    const files: Record<string, { loaded: number; total: number }> = {};
    const progress_callback = (p: ProgressInfo) => {
      if (p.status !== 'progress') return;
      files[p.file] = { loaded: p.loaded, total: p.total };
      const all = Object.values(files);
      const pct = (100 * all.reduce((s, f) => s + f.loaded, 0)) / Math.max(1, all.reduce((s, f) => s + f.total, 0));
      postMessage({ type: 'progress', progress: Math.round(pct) });
    };
    const opts = { dtype: 'q8' as const, progress_callback };
    const [tokenizer, processor, textModel, vision] = await Promise.all([
      AutoTokenizer.from_pretrained(MODEL, { progress_callback }),
      AutoProcessor.from_pretrained(MODEL, { progress_callback }),
      CLIPTextModelWithProjection.from_pretrained(MODEL, opts),
      CLIPVisionModelWithProjection.from_pretrained(MODEL, opts),
    ]);
    // Text embeddings never change: compute once.
    const inputs = tokenizer(KEYS.flatMap((k) => PROMPTS[k]), { padding: true, truncation: true });
    const { text_embeds } = (await textModel(inputs)) as { text_embeds: Tensor };
    const text = normalise(text_embeds.tolist() as number[][]);
    postMessage({ type: 'ready' });
    return { vision, processor, text };
  })();
  ready.catch(() => { ready = undefined; }); // a failed download must not block the next try
  return ready;
}

const normalise = (rows: number[][]) => rows.map((r) => {
  const n = Math.hypot(...r);
  return r.map((v) => v / n);
});
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

async function classify(blob: Blob): Promise<Labels> {
  const { vision, processor, text } = await load();
  const image = await RawImage.fromBlob(blob);
  const { image_embeds } = (await vision(await processor(image))) as { image_embeds: Tensor };
  const img = normalise(image_embeds.tolist() as number[][])[0];
  const labels = {} as Labels;
  KEYS.forEach((k, i) => {
    const yes = dot(img, text[2 * i]), no = dot(img, text[2 * i + 1]);
    labels[k] = 1 / (1 + Math.exp(-100 * (yes - no))); // CLIP logit scale = 100
  });
  return labels;
}

self.onmessage = async (e: MessageEvent<{ type: 'load' } | { type: 'run'; id: number; blob: Blob }>) => {
  try {
    if (e.data.type === 'load') await load();
    else postMessage({ type: 'result', id: e.data.id, labels: await classify(e.data.blob) });
  } catch (err) {
    postMessage({ type: 'error', id: e.data.type === 'run' ? e.data.id : -1, message: (err as Error).message });
  }
};
