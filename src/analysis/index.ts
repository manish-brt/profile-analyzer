// Runs every on-device detector and builds the Signals object (numbers and labels only).

import type { Box, Labels, Mode, Signals } from '../../shared/types';
import { measurePixels, type IssueGrid } from './pixels';
import { captureAgeYears, scanProvenance } from './provenance';

// MediaPipe and TensorFlow.js are large: load them after the page has painted, not in the first bundle.
const models = () => Promise.all([import('./face'), import('./segment'), import('./moderation')]);
const START_FAILED = 'The photo checker couldn’t start. Check your connection and try again.';
/** Library and CDN errors are unreadable for users: replace them with one plain message. */
const plain = <T,>(p: Promise<T>) => p.catch((err) => { console.error(err); throw new Error(START_FAILED); });

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 15 * 1024 * 1024;
const LONG_SIDE = 1024;
const SMART_SIDE = 768;
const CLIP_WAIT_MS = 20_000; // model still downloading or too slow: score without it, the report says so

export const STEPS = [
  'Reading your photo',
  'Finding your face',
  'Checking light & sharpness',
  'Reading the background',
  'Safety & AI checks',
  'Scoring',
] as const;

// ---------- CLIP worker client ----------

const worker = new Worker(new URL('./clip.worker.ts', import.meta.url), { type: 'module' });
const pending = new Map<number, { resolve: (l: Labels) => void; reject: (e: Error) => void }>();
let nextId = 0;
export const clipState = { progress: 0, ready: false, failed: false, listeners: new Set<() => void>() };
const notify = () => clipState.listeners.forEach((l) => l());

worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'progress') { clipState.progress = m.progress; notify(); }
  else if (m.type === 'ready') { clipState.ready = true; clipState.failed = false; notify(); }
  else if (m.type === 'result') { pending.get(m.id)?.resolve(m.labels); pending.delete(m.id); }
  else if (m.type === 'error') {
    if (m.id === -1) { clipState.failed = true; notify(); }
    pending.get(m.id)?.reject(new Error(m.message));
    pending.delete(m.id);
  }
};

function runClip(blob: Blob): Promise<Labels | null> {
  const id = nextId++;
  const result = new Promise<Labels>((resolve, reject) => pending.set(id, { resolve, reject }));
  worker.postMessage({ type: 'run', id, blob });
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), CLIP_WAIT_MS));
  return Promise.race([result, timeout]).catch(() => null);
}

/** Start downloading every model in the background on page open. */
export function preloadModels() {
  worker.postMessage({ type: 'load' });
  return models().then(([f, sg, m]) => Promise.allSettled([f.loadFace(), sg.loadSegmenter(), m.loadModeration()]));
}

// ---------- Pipeline ----------

export function checkFile(file: File): string | null {
  if (/heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return 'HEIC photos can’t be read in most browsers. Please convert it to JPEG first.';
  // Some systems drop files with no MIME type: fall back to the extension.
  const type = file.type || ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as Record<string, string>)[file.name.split('.').pop()?.toLowerCase() ?? ''] || '';
  if (!ACCEPTED.includes(type)) return 'Please upload a JPEG, PNG or WebP image.';
  if (file.size > MAX_BYTES) return 'That file is over 15 MB. Please use a smaller copy.';
  return null;
}

export interface Analysis {
  signals: Signals;
  overlay: { otherBoxes: Box[]; grid: IssueGrid }; // where the issues are; never leaves the browser
  smartImage?: string; // base64 JPEG (768 px), made only in Smart mode
}

/** onStep reports each pipeline step; after face detection it also passes the face box so the UI can lock on. */
export async function analyzePhoto(file: File, mode: Mode, onStep: (i: number, faceBox?: Box | null) => void): Promise<Analysis> {
  onStep(0);
  const [{ detectFace }, { segmentPerson }, { nsfwScore }] = await plain(models());
  const bytes = await file.arrayBuffer(); // read before the canvas re-encode wipes metadata
  const aiDeclared = scanProvenance(bytes);
  const ageYears = captureAgeYears(bytes, Date.now());
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This file could not be opened as an image.');
  });
  const width = bitmap.width, height = bitmap.height;
  const canvas = drawScaled(bitmap, LONG_SIDE);
  bitmap.close();
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const blob = await toBlob(canvas, 0.9);
  const clipPromise = runClip(blob); // runs in the worker while the main thread does the rest

  onStep(1);
  const seg = await plain(segmentPerson(canvas));
  const face = await plain(detectFaceOrSmall(canvas, seg, detectFace));

  onStep(2, face.faceBox);
  const { grid, ...px } = measurePixels(img, face.faceBox, seg); // light, sharpness and background in one pass
  onStep(3);

  onStep(4);
  const [nsfw, clip] = await Promise.all([plain(nsfwScore(canvas)), clipPromise]);
  const smartImage = mode === 'smart' ? await blobToBase64(await toBlob(drawScaled(canvas, SMART_SIDE), 0.85)) : undefined;

  onStep(5);
  return {
    signals: {
      width, height, faceCount: face.faceCount, bgFaceCount: face.bgFaceCount, faceBox: face.faceBox,
      yaw: face.yaw, pitch: face.pitch, smile: face.smile, eyesOpen: face.eyesOpen, gazeOff: face.gazeOff,
      faceHeightRatio: face.faceBox?.h ?? 0, ...px, nsfw, clip, aiDeclared, ageYears,
    },
    overlay: { otherBoxes: face.otherBoxes, grid },
    smartImage,
  };
}

/**
 * The face detector shrinks the whole image to a small square, so a face in a full-body shot can vanish.
 * If no face is found, look again in a crop of the top of the person the segmenter found.
 */
async function detectFaceOrSmall(
  canvas: HTMLCanvasElement,
  seg: { mask: Float32Array; width: number; height: number },
  detectFace: typeof import('./face').detectFace,
) {
  const first = await detectFace(canvas);
  if (first.faceCount > 0) return first;

  let x0 = seg.width, y0 = seg.height, x1 = 0;
  for (let y = 0; y < seg.height; y++)
    for (let x = 0; x < seg.width; x++)
      if (seg.mask[y * seg.width + x] >= 0.5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); }
  if (x1 <= x0) return first; // no person either

  // Square crop from the top of the person, as wide as the person, in canvas pixels.
  const sx = canvas.width / seg.width, sy = canvas.height / seg.height;
  const cx = x0 * sx, cy = y0 * sy, cw = Math.max(64, (x1 - x0) * sx), ch = Math.min(canvas.height - cy, cw);
  const crop = document.createElement('canvas');
  crop.width = Math.round(cw); crop.height = Math.round(ch);
  crop.getContext('2d')!.drawImage(canvas, cx, cy, cw, ch, 0, 0, crop.width, crop.height);
  const second = await detectFace(crop);
  const remap = (b: Box): Box => ({ x: (cx + b.x * cw) / canvas.width, y: (cy + b.y * ch) / canvas.height, w: (b.w * cw) / canvas.width, h: (b.h * ch) / canvas.height });
  return { ...second, faceBox: second.faceBox && remap(second.faceBox), otherBoxes: second.otherBoxes.map(remap) };
}

function drawScaled(src: CanvasImageSource & { width: number; height: number }, longSide: number) {
  const scale = Math.min(1, longSide / Math.max(src.width, src.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(src.width * scale);
  canvas.height = Math.round(src.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // transparent PNG/WebP corners would otherwise read as black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const toBlob = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', q));

async function blobToBase64(b: Blob) {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
