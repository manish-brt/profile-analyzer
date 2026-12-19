// Trust boundary: the browser is not trusted, so check shape and ranges before scoring.

import type { AnalyzeRequest, Signals } from '../shared/types.js';
import { LABEL_KEYS } from '../shared/types.js';

const NUMBER_FIELDS: (keyof Signals)[] = [
  'width', 'height', 'faceCount', 'bgFaceCount', 'faceHeightRatio', 'yaw', 'pitch', 'smile', 'eyesOpen', 'gazeOff',
  'blurFace', 'blurImage', 'clipHigh', 'clipLow', 'contrastFace', 'backlitRatio', 'subjectFill', 'bgClutter', 'nsfw',
];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const in01 = (v: unknown) => isNum(v) && v >= 0 && v <= 1;

export function validate(body: AnalyzeRequest): string | null {
  if (!body || !['private', 'smart'].includes(body.mode)) return 'mode must be "private" or "smart"';
  if (!Array.isArray(body.photos) || body.photos.length < 1 || body.photos.length > 3) return 'send 1 to 3 photos';
  for (const [i, p] of body.photos.entries()) {
    const s = p?.signals;
    const at = `photo ${i + 1}`;
    if (!s) return `${at}: missing signals`;
    for (const f of NUMBER_FIELDS) if (!isNum(s[f])) return `${at}: ${f} must be a number`;
    const b = s.faceBox;
    if (b !== null && !(b && in01(b.x) && in01(b.y) && in01(b.w) && in01(b.h))) return `${at}: faceBox must be null or x, y, w, h between 0 and 1`;
    if (s.clip !== null && !(s.clip && LABEL_KEYS.every((k) => in01(s.clip![k])))) return `${at}: clip must be null or every label between 0 and 1`;
    if (typeof s.aiDeclared?.found !== 'boolean') return `${at}: aiDeclared.found must be a boolean`;
    // Missing is allowed: a browser still holding the older page does not send it.
    if (s.ageYears != null && !(isNum(s.ageYears) && s.ageYears >= 0)) return `${at}: ageYears must be null or a number from 0 up`;
    if (p.image !== undefined && typeof p.image !== 'string') return `${at}: image must be base64 text`;
  }
  return null;
}
