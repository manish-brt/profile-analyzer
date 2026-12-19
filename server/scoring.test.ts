import { describe, expect, it } from 'vitest';
import { rankReports, ramp, scorePhoto } from './scoring';
import type { GeminiLabels, Labels, Signals } from '../shared/types';
import { LABEL_KEYS } from '../shared/types';

const noLabels = Object.fromEntries(LABEL_KEYS.map((k) => [k, 0.05])) as Labels;

/** A good, well-lit solo portrait. Tests override what they need. */
const good = (over: Partial<Signals> = {}): Signals => ({
  width: 1200, height: 1500,
  faceCount: 1,
  bgFaceCount: 0,
  faceBox: { x: 0.35, y: 0.12, w: 0.3, h: 0.3 },
  faceHeightRatio: 0.3,
  yaw: 3, pitch: 2,
  smile: 0.5, eyesOpen: 0.9, gazeOff: 0.1,
  blurFace: 150, blurImage: 200,
  clipHigh: 0.005, clipLow: 0.005,
  contrastFace: 45, backlitRatio: 1,
  subjectFill: 0.4, bgClutter: 0.03,
  nsfw: 0.01,
  clip: { ...noLabels },
  aiDeclared: { found: false },
  ageYears: null,
  ...over,
});

describe('ramp', () => {
  it('interpolates and clamps', () => {
    const pts: [number, number][] = [[0, 0], [10, 1]];
    expect(ramp(-5, pts)).toBe(0);
    expect(ramp(5, pts)).toBe(0.5);
    expect(ramp(50, pts)).toBe(1);
  });
});

describe('verdict bands', () => {
  it('good portrait -> Use it', () => {
    const r = scorePhoto(good());
    expect(r.score).toBeGreaterThanOrEqual(7);
    expect(r.verdict).toBe('use');
  });

  it('mediocre photo -> Could work', () => {
    const r = scorePhoto(good({ blurImage: 50, blurFace: 40, contrastFace: 18, clipHigh: 0.08, bgClutter: 0.18, smile: 0.02, gazeOff: 0.6, faceHeightRatio: 0.1 }));
    expect(r.verdict).toBe('maybe');
  });

  it('poor photo -> Don’t use with fixes sorted by gain', () => {
    const r = scorePhoto(good({ blurImage: 15, blurFace: 10, clipHigh: 0.2, contrastFace: 10, bgClutter: 0.3, gazeOff: 0.9, yaw: 30, faceHeightRatio: 0.07, subjectFill: 0.1 }));
    expect(r.verdict).toBe('dont');
    const gains = r.fixes.map((f) => f.gain);
    expect(gains).toEqual([...gains].sort((a, b) => b - a));
    expect(r.projected).toBeGreaterThan(r.score!);
  });
});

describe('hard stops', () => {
  it('no face -> not a profile photo, no score', () => {
    const r = scorePhoto(good({ faceCount: 0, faceBox: null }));
    expect(r.verdict).toBe('notprofile');
    expect(r.score).toBeNull();
    expect(r.fixes[0].text).toMatch(/face/);
  });

  it('a drawing or logo -> not a profile photo', () => {
    expect(scorePhoto(good({ clip: { ...noLabels, illustration: 0.95 } })).verdict).toBe('notprofile');
  });

  it('artwork with a high NSFW score but no face is "not a profile photo", not blocked', () => {
    expect(scorePhoto(good({ faceCount: 0, faceBox: null, nsfw: 0.77 })).verdict).toBe('notprofile');
    expect(scorePhoto(good({ nsfw: 0.77 })).verdict).toBe('blocked');
  });

  it('people in the background lower the background score', () => {
    const bg = (r: ReturnType<typeof scorePhoto>) => r.factors.find((f) => f.key === 'background')!.score;
    const r = scorePhoto(good({ bgFaceCount: 3 }));
    expect(bg(r)).toBeLessThan(bg(scorePhoto(good())));
    expect(r.reasons.map((x) => x.text).join()).toMatch(/background/);
  });

  it('group photo caps at 4 and offers the cap lift as a fix', () => {
    const r = scorePhoto(good({ faceCount: 3 }));
    expect(r.score).toBe(4);
    expect(r.cap?.value).toBe(4);
    expect(r.fixes[0].text).toMatch(/solo/);
  });

  it('sunglasses caps at 5', () => {
    const r = scorePhoto(good({ clip: { ...noLabels, sunglasses: 0.8 } }));
    expect(r.score).toBe(5);
    expect(r.verdict).toBe('dont');
  });

  it('two stops with the same cap still show both tips', () => {
    const r = scorePhoto(good({ clip: { ...noLabels, sunglasses: 0.9, faceCovered: 0.9 } }));
    expect(r.fixes.map((f) => f.text).join()).toMatch(/sunglasses.*full face/);
    expect(r.reasons.find((x) => /Sunglasses/.test(x.text))?.kind).toBe('estimated');
  });

  it('the headline says "Capped" only when the cap lowered the score', () => {
    const r = scorePhoto(good({ faceCount: 2, yaw: 60, blurFace: 0, blurImage: 0, contrastFace: 0, clipHigh: 0.5, eyesOpen: 0, gazeOff: 1, bgClutter: 0.5, subjectFill: 0, smile: 0, backlitRatio: 0.1, width: 500, height: 300 }));
    expect(r.score).toBeLessThan(4);
    expect(r.headline).not.toMatch(/Capped/);
  });

  it('an old photo gets a note and keeps its score; a recent or undated one gets none', () => {
    const old = scorePhoto(good({ ageYears: 4.2 }));
    expect(old.reasons.map((x) => x.text).join()).toMatch(/about 4 years ago/);
    expect(old.score).toBe(scorePhoto(good()).score);
    for (const ageYears of [null, 1.9]) expect(scorePhoto(good({ ageYears })).reasons.map((x) => x.text).join()).not.toMatch(/years ago/);
  });

  it('low resolution caps at 4', () => {
    expect(scorePhoto(good({ width: 300, height: 380 })).score).toBeLessThanOrEqual(4);
  });

  it('a fix that lifts a cap and improves a factor counts both in the projection', () => {
    const r = scorePhoto(good({ width: 300, height: 380, bgClutter: 0.2 }));
    const uncapped = scorePhoto(good({ width: 1080, height: 1350, bgClutter: 0.2 }));
    expect(r.fixes[0].text).toMatch(/full-size/);
    expect(r.projected).toBeCloseTo(Math.min(10, uncapped.score! + (uncapped.fixes.find((f) => !/full-size/.test(f.text))?.gain ?? 0)), 0);
  });

  it('NSFW blocks with no score', () => {
    const r = scorePhoto(good({ nsfw: 0.9 }));
    expect(r.verdict).toBe('blocked');
    expect(r.score).toBeNull();
  });

  it('declared AI provenance caps at 2', () => {
    const r = scorePhoto(good({ aiDeclared: { found: true, source: 'iptc', detail: 'IPTC: trainedAlgorithmicMedia' } }));
    expect(r.score).toBeLessThanOrEqual(2);
    expect(r.ai.status).toBe('declared');
  });

  it('AI-looking estimate is never a hard stop', () => {
    const r = scorePhoto(good({ clip: { ...noLabels, aiLooking: 0.95 } }));
    expect(r.cap).toBeNull();
    expect(r.ai.status).toBe('likely');
    expect(r.score).toBeGreaterThan(5);
  });
});

describe('reasons', () => {
  it('never praises eye contact while looking away', () => {
    const texts = scorePhoto(good({ gazeOff: 0.45, smile: 0.4 })).reasons.map((r) => r.text).join();
    expect(texts).not.toMatch(/on the camera/);
    expect(texts).toMatch(/Looking away/);
  });
});

describe('fairness', () => {
  it('a darker face with good contrast keeps full lighting points', () => {
    // Low absolute face luminance shows up only as a lower backlit ratio, and still within tolerance.
    const r = scorePhoto(good({ backlitRatio: 0.65, contrastFace: 40 }));
    expect(r.factors.find((f) => f.key === 'lighting')!.score).toBe(1);
  });

  it('a neutral expression is not a hard stop and loses at most ~0.3 points', () => {
    const smiling = scorePhoto(good()).score!;
    const neutral = scorePhoto(good({ smile: 0 }));
    expect(neutral.cap).toBeNull();
    expect(smiling - neutral.score!).toBeLessThanOrEqual(0.31);
  });
});

describe('Gemini reconciliation', () => {
  const gem = (over: Partial<GeminiLabels['labels']> = {}, faceCount = 1): GeminiLabels => ({
    faceCount, unsafe: false,
    labels: { ...Object.fromEntries(LABEL_KEYS.map((k) => [k, { present: false, confidence: 0.9 }])), ...over } as GeminiLabels['labels'],
  });

  it('keeps the detector face count and notes the discarded claim', () => {
    const r = scorePhoto(good(), gem({}, 2), 'on');
    expect(r.cap).toBeNull();
    expect(r.notes.join()).toMatch(/kept detector/);
  });

  it('strong disagreement with an unsure Gemini halves the penalty and is marked uncertain', () => {
    const r = scorePhoto(good(), gem({ sunglasses: { present: true, confidence: 0.8 } }), 'on');
    expect(r.cap).toBeNull(); // 0.8 / 2 < 0.7 threshold
    expect(r.notes.join()).toMatch(/uncertain/);
  });

  it('a sure Gemini overrides CLIP', () => {
    const clipSaysYes = good({ clip: { ...noLabels, sunglasses: 0.9 } });
    expect(scorePhoto(clipSaysYes, gem({ sunglasses: { present: false, confidence: 0.99 } }), 'on').cap).toBeNull();
    expect(scorePhoto(good(), gem({ sunglasses: { present: true, confidence: 0.95 } }), 'on').cap?.value).toBe(5);
  });

  it('Gemini unsafe blocks', () => {
    expect(scorePhoto(good(), { ...gem(), unsafe: true }, 'on').verdict).toBe('blocked');
  });
});

describe('ranking', () => {
  it('orders by score and explains with factor differences', () => {
    const reports = [
      scorePhoto(good({ contrastFace: 12, clipHigh: 0.1 })),
      scorePhoto(good()),
      scorePhoto(good({ faceCount: 2 })),
    ];
    const { order, explanations } = rankReports(reports);
    expect(order).toEqual([1, 0, 2]);
    expect(explanations[0]).toMatch(/lighting/);
    expect(explanations[1]).toMatch(/capped/);
  });

  it('two unrated photos are not both "last"', () => {
    const none = scorePhoto(good({ faceCount: 0, faceBox: null }));
    expect(rankReports([none, scorePhoto(good()), none]).explanations).toEqual([expect.stringMatching(/comes last/), expect.stringMatching(/#2 and #3 can’t be rated/)]);
  });

  it('breaks ties on face visibility', () => {
    const a = scorePhoto(good());
    const b = { ...a, factors: a.factors.map((f) => (f.key === 'face' ? { ...f, score: f.score - 0.1 } : f)) };
    expect(rankReports([b, a]).order).toEqual([1, 0]);
  });
});
