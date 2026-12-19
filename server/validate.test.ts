import { describe, expect, it } from 'vitest';
import { parseLabels, tryNextModel } from './gemini';
import { validate } from './validate';
import type { AnalyzeRequest, Signals } from '../shared/types';
import { LABEL_KEYS } from '../shared/types';

const signals = (over: Partial<Signals> = {}): Signals => ({
  width: 1000, height: 1250, faceCount: 1, bgFaceCount: 0, faceBox: { x: 0.3, y: 0.1, w: 0.3, h: 0.3 },
  faceHeightRatio: 0.3, yaw: 0, pitch: 0, smile: 0.5, eyesOpen: 0.9, gazeOff: 0.1,
  blurFace: 100, blurImage: 100, clipHigh: 0, clipLow: 0, contrastFace: 40, backlitRatio: 1, subjectFill: 0.4, bgClutter: 0.05,
  nsfw: 0, clip: Object.fromEntries(LABEL_KEYS.map((k) => [k, 0.1])) as Signals['clip'], aiDeclared: { found: false }, ageYears: null,
  ...over,
});
const req = (s: unknown, n = 1) => ({ mode: 'private', photos: Array.from({ length: n }, () => ({ signals: s })) }) as AnalyzeRequest;

describe('validate (trust boundary)', () => {
  it('accepts a valid payload, with or without CLIP and a face', () => {
    expect(validate(req(signals()))).toBeNull();
    expect(validate(req(signals({ clip: null, faceBox: null, faceCount: 0 })))).toBeNull();
    expect(validate(req({ ...signals(), ageYears: undefined }))).toBeNull(); // older cached page
  });

  it('rejects bad input', () => {
    expect(validate(req(signals({ smile: Number.NaN })))).toMatch(/smile/);
    expect(validate(req(signals({ faceBox: {} as Signals['faceBox'] })))).toMatch(/faceBox/);
    expect(validate(req(signals({ faceBox: { x: 2, y: 0, w: 0.1, h: 0.1 } })))).toMatch(/faceBox/);
    expect(validate(req(signals({ clip: { sunglasses: 'x' } as unknown as Signals['clip'] })))).toMatch(/clip/);
    expect(validate(req(signals(), 4))).toMatch(/1 to 3/);
    expect(validate({ mode: 'evil', photos: [] } as unknown as AnalyzeRequest)).toMatch(/mode/);
  });
});

describe('tryNextModel (Gemini fallback)', () => {
  it('moves on when busy, rate-limited or missing; stops otherwise', () => {
    expect(tryNextModel({ status: 503, message: '' })).toBe(true);
    expect(tryNextModel({ status: 429 })).toBe(true);
    expect(tryNextModel({ status: 404 })).toBe(true);
    expect(tryNextModel({ status: 400 })).toBe(false);
    expect(tryNextModel(new Error('{"error":{"code":503,"message":"high demand"}}'))).toBe(true);
    expect(tryNextModel(new Error('This operation was aborted'))).toBe(false);
  });
});

describe('parseLabels (Gemini answer)', () => {
  const good = { faceCount: 1, unsafe: false, labels: Object.fromEntries(LABEL_KEYS.map((k) => [k, { present: false, confidence: 0.9 }])) };
  it('accepts a well-formed answer', () => {
    expect(parseLabels(JSON.stringify(good))).not.toBeNull();
  });
  it('rejects anything malformed, so the Private result is used', () => {
    expect(parseLabels('{}')).toBeNull();
    expect(parseLabels('not json')).toBeNull();
    expect(parseLabels(undefined)).toBeNull();
    expect(parseLabels(JSON.stringify({ ...good, labels: { ...good.labels, sunglasses: { present: true } } }))).toBeNull();
    expect(parseLabels(JSON.stringify({ ...good, labels: { ...good.labels, sunglasses: { present: true, confidence: 1.5 } } }))).toBeNull();
  });
});
