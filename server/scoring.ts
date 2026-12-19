// All scoring logic lives here. Pure functions: Signals (+ optional Gemini labels) -> Report.
// Models only supply signals; these rules decide the score.

import type {
  Factor, Fix, GeminiLabels, Kind, LabelKey, Labels, Reason, Report, Signals, Verdict,
} from '../shared/types.js';
import { LABEL_KEYS } from '../shared/types.js';

// ---------- Tunable constants ----------

export const WEIGHTS = {
  face: 0.25,
  lighting: 0.15,
  sharpness: 0.15,
  expression: 0.15,
  framing: 0.1,
  background: 0.1,
  authenticity: 0.1,
} as const;
type FactorKey = keyof typeof WEIGHTS;

const LABELS: Record<FactorKey, string> = {
  face: 'Face visibility',
  lighting: 'Lighting',
  sharpness: 'Sharpness',
  expression: 'Expression',
  framing: 'Framing',
  background: 'Background',
  authenticity: 'Authenticity',
};

const STRENGTHS: Record<FactorKey, string> = {
  face: 'Your face is clear, sharp and fills a good share of the frame',
  lighting: 'Even, well-balanced light on your face',
  sharpness: 'Crisp, high-resolution photo',
  expression: 'Warm expression with eyes open and on the camera',
  framing: 'Well framed: centred with good headroom',
  background: 'Clean background that keeps the focus on you',
  authenticity: 'Looks natural and unedited',
};

const NSFW_BLOCK = 0.9; // block outright
const NSFW_WITH_FACE = 0.7; // block when there is also a person; art without a face hits 0.7+ too
const ILLUSTRATION_GATE = 0.85; // "not a photo" (estimated, so a high bar)
const AI_LIKELY = 0.75;
const LABEL_STOP = 0.6; // face covered hard stop
const SUNGLASSES_STOP = 0.7; // CLIP mixes up clear glasses at ~0.5–0.6
const MIN_SHORT_SIDE = 400;
const GEMINI_CONFIDENT = 0.6;
const GEMINI_SURE = 0.85;
const STRENGTH_AT = 0.8;
const WEAKNESS_BELOW = 0.6; // factor score
const SUB_WEAK_BELOW = 0.55; // one input this weak is worth saying even if its factor is fine
const FIX_BELOW = 0.9;
const OLD_PHOTO_YEARS = 2; // older than this gets a note; the score does not change

// ---------- Helpers ----------

/** Piecewise-linear ramp through [x, y] points, clamped at both ends. */
export function ramp(x: number, points: [number, number][]): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return points[points.length - 1][1];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** One measured input of a factor, with what to say and do when it is weak. */
interface Sub {
  value: number; // 0–1
  weight: number; // share inside the factor
  weak: string; // weakness text, names the measured cause
  tip: string; // concrete fix
}

interface FactorResult {
  score: number;
  kind: Kind;
  subs: Sub[];
}

const combine = (subs: Sub[], kind: Kind = 'measured'): FactorResult => ({
  score: subs.reduce((sum, s) => sum + s.value * s.weight, 0) / subs.reduce((s, x) => s + x.weight, 0),
  kind,
  subs,
});

// ---------- Label reconciliation (CLIP vs Gemini) ----------

export function reconcileLabels(s: Signals, gemini: GeminiLabels | null, notes: string[]) {
  const labels = {} as Labels;
  for (const key of LABEL_KEYS) {
    const local = s.clip?.[key] ?? 0;
    const g = gemini?.labels[key];
    if (!g) {
      labels[key] = local;
      continue;
    }
    const gProb = g.present ? g.confidence : 1 - g.confidence;
    const disagree = s.clip && Math.abs(gProb - local) > 0.5;
    if (g.confidence >= GEMINI_SURE) {
      labels[key] = gProb; // Gemini is far more reliable than zero-shot CLIP when it is sure
      if (disagree) notes.push(`"${key}": CLIP ${pct(local)} vs Gemini ${pct(gProb)} (sure) — kept Gemini.`);
    } else if (disagree) {
      labels[key] = Math.max(gProb, local) / 2; // strong disagreement: uncertain, penalty halved
      notes.push(`"${key}": CLIP ${pct(local)} vs Gemini ${pct(gProb)} — marked uncertain, penalty halved.`);
    } else if (g.confidence >= GEMINI_CONFIDENT) {
      labels[key] = gProb;
    } else {
      labels[key] = local;
    }
  }
  if (gemini && gemini.faceCount !== s.faceCount) {
    notes.push(`Gemini said ${gemini.faceCount} face(s); detector found ${s.faceCount} — kept detector.`);
  }
  return labels;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

// ---------- Factors ----------

function faceFactor(s: Signals): FactorResult {
  if (!s.faceBox) return { score: 0, kind: 'measured', subs: [{ value: 0, weight: 1, weak: 'No face found', tip: 'Use a photo where your face is clearly visible' }] };
  const angle = Math.max(Math.abs(s.yaw), Math.abs(s.pitch));
  return combine([
    {
      value: ramp(s.faceHeightRatio, [[0.07, 0], [0.2, 1], [0.5, 1], [0.75, 0.5]]),
      weight: 0.4,
      weak: s.faceHeightRatio < 0.2 ? 'Your face is small in the frame' : 'Too close: your face is cropped tight',
      tip: s.faceHeightRatio < 0.2 ? 'Crop in or step closer so your face fills about a third of the photo' : 'Step back a little so your head and shoulders fit',
    },
    { value: ramp(angle, [[12, 1], [35, 0]]), weight: 0.3, weak: `Head turned about ${Math.round(angle)}° from the camera`, tip: 'Face the camera; a slight angle is fine' },
    { value: ramp(s.blurFace, [[15, 0], [80, 1]]), weight: 0.3, weak: 'Your face is soft or out of focus', tip: 'Tap your face on screen to focus before shooting' },
  ]);
}

function lightingFactor(s: Signals): FactorResult {
  // Uses clipping and contrast, not absolute brightness, so darker skin is not marked "underexposed".
  return combine([
    { value: ramp(s.clipHigh + s.clipLow, [[0.02, 1], [0.15, 0]]), weight: 0.4, weak: s.clipHigh >= s.clipLow ? 'Parts of the photo are blown out to white' : 'Large areas are crushed to black', tip: 'Avoid harsh direct sun; shoot in open shade or by a window' },
    { value: ramp(s.contrastFace, [[12, 0], [30, 1], [75, 1], [95, 0.6]]), weight: 0.4, weak: s.contrastFace < 30 ? 'Flat, low-contrast light on your face' : 'Harsh light with strong shadows on your face', tip: 'Face soft light from a window or the open sky' },
    { value: ramp(s.backlitRatio, [[0.3, 0], [0.6, 1]]), weight: 0.2, weak: 'Strong backlight: your face is much darker than the background', tip: 'Turn around so the light is in front of you, not behind' },
  ]);
}

// Same words in the factor and the hard stop, so the two merge into one reason and one fix.
const lowRes = (px: number) => `Low resolution (${px}px on the short side): it will look pixelated`;
const LOW_RES_TIP = 'Upload the original, full-size photo, not a screenshot or compressed copy';

function sharpnessFactor(s: Signals): FactorResult {
  const short = Math.min(s.width, s.height);
  return combine([
    { value: ramp(s.blurImage, [[20, 0], [120, 1]]), weight: 0.7, weak: 'The photo is blurry overall', tip: 'Hold still, use more light, or use the back camera' },
    { value: ramp(short, [[MIN_SHORT_SIDE, 0.3], [1080, 1]]), weight: 0.3, weak: lowRes(short), tip: LOW_RES_TIP },
  ]);
}

function expressionFactor(s: Signals): FactorResult {
  // A closed-mouth smile scores fully; a neutral face keeps 60% and is never called out as a weakness.
  return combine([
    { value: ramp(s.smile, [[0.05, 0.6], [0.3, 1]]), weight: 0.35, weak: 'Neutral or serious expression', tip: 'A relaxed, natural smile tends to land best' },
    { value: ramp(s.eyesOpen, [[0.35, 0], [0.7, 1]]), weight: 0.35, weak: 'Your eyes look closed or half-closed', tip: 'Retake with eyes open; blink right before the shot' },
    { value: ramp(s.gazeOff, [[0.3, 1], [0.5, 0.2]]), weight: 0.3, weak: 'Looking away from the camera', tip: 'Look into the lens for direct eye contact' },
  ]);
}

function framingFactor(s: Signals): FactorResult {
  const b = s.faceBox;
  const centreOff = b ? Math.abs(b.x + b.w / 2 - 0.5) : 0.5;
  const headroom = b ? b.y : 0;
  const tall = s.height / s.width;
  return combine([
    { value: ramp(centreOff, [[0.12, 1], [0.32, 0.3]]), weight: 0.3, weak: 'You are off to the side of the frame', tip: 'Crop so your face sits near the centre' },
    { value: ramp(headroom, [[0, 0.2], [0.04, 1], [0.3, 1], [0.5, 0.3]]), weight: 0.25, weak: headroom < 0.04 ? 'Top of your head is cut off' : 'Lots of empty space above your head', tip: headroom < 0.04 ? 'Leave a little space above your head' : 'Crop some empty space from the top' },
    { value: ramp(tall, [[0.6, 0.3], [0.95, 1]]), weight: 0.2, weak: 'Wide landscape shape crops badly on profile cards', tip: 'Use a portrait (4:5) or square crop' },
    { value: ramp(s.subjectFill, [[0.08, 0.2], [0.22, 1], [0.9, 1]]), weight: 0.25, weak: 'You take up very little of the photo', tip: 'Crop closer so you are the clear subject' },
  ]);
}

// Measured edge density only: CLIP's "cluttered" label called plain studio walls cluttered in testing.
function backgroundFactor(s: Signals): FactorResult {
  const subs: Sub[] = [
    { value: ramp(s.bgClutter, [[0.06, 1], [0.22, 0.2]]), weight: 0.7, weak: 'Busy background with lots of detail', tip: 'Stand in front of a plain wall, greenery or open sky' },
  ];
  if (s.bgFaceCount > 0) subs.push({ value: ramp(s.bgFaceCount, [[0, 1], [1, 0.4], [3, 0.1]]), weight: 1, weak: `Other people in the background (${s.bgFaceCount}) pull attention from you`, tip: 'Pick a spot with no one behind you, or crop them out' });
  return combine(subs);
}

function authenticityFactor(labels: Labels): FactorResult {
  const penalty = (p: number, max: number, from = 0.5, to = 0.9) => 1 - ramp(p, [[from, 0], [to, max]]);
  return combine(
    [
      // CLIP over-calls "AI-looking" and "filtered" on studio portraits, so these start late.
      { value: penalty(labels.aiLooking, 1, 0.65, 0.95), weight: 1, weak: 'Looks AI-generated or cartoon-like (estimate)', tip: 'Use a real, recent photo of yourself' },
      { value: penalty(labels.screenshot, 1), weight: 1, weak: 'Looks like a screenshot of another photo', tip: 'Upload the original file instead of a screenshot' },
      { value: penalty(labels.heavyFilter, 0.6, 0.8, 0.98), weight: 1, weak: 'Heavy filter or smoothing', tip: 'Use the unfiltered version; light edits are fine' },
      { value: penalty(labels.mirrorSelfie, 0.5), weight: 1, weak: 'Mirror selfie', tip: 'Ask a friend to take the photo, or use a timer' },
      { value: penalty(labels.carSelfie, 0.3), weight: 1, weak: 'Car selfie', tip: 'Take it outside the car in natural light' },
    ].sort((a, b) => a.value - b.value).slice(0, 1), // the worst issue decides
    'estimated',
  );
}

// ---------- Hard stops ----------

interface Stop {
  cap: number;
  reason: string;
  tip: string;
  kind: Kind; // 'estimated' when a label model, not a measurement, raised it
}

function hardStops(s: Signals, labels: Labels): Stop[] {
  const stops: Stop[] = [];
  if (s.aiDeclared.found) stops.push({ cap: 2, reason: 'This file says it was made by AI. Dating profiles need real photos of you.', tip: 'Use a real photo of yourself', kind: 'measured' });
  if (s.faceCount > 1) stops.push({ cap: 4, reason: 'Group photo: matches cannot tell which one is you', tip: 'Use a solo photo, or crop the others out', kind: 'measured' });
  // Face-specific labels only mean something when there is a face.
  if (s.faceCount > 0 && labels.sunglasses >= SUNGLASSES_STOP) stops.push({ cap: 5, reason: 'Sunglasses hide your eyes', tip: 'Take off the sunglasses', kind: 'estimated' });
  if (s.faceCount > 0 && labels.faceCovered >= LABEL_STOP) stops.push({ cap: 5, reason: 'Part of your face is covered', tip: 'Show your full face: no mask, hand or hat shadow', kind: 'estimated' });
  if (Math.min(s.width, s.height) < MIN_SHORT_SIDE) stops.push({ cap: 4, reason: lowRes(Math.min(s.width, s.height)), tip: LOW_RES_TIP, kind: 'measured' });
  return stops.sort((a, b) => a.cap - b.cap);
}

// ---------- Main ----------

export function scorePhoto(s: Signals, gemini: GeminiLabels | null = null, smart: Report['smart'] = 'off'): Report {
  const notes: string[] = [];
  const labels = reconcileLabels(s, gemini, notes);
  const ai = aiStatus(s, labels);

  const unrated = (verdict: Verdict, headline: string, reason: Reason | null, fix: string | null): Report => ({
    score: null, verdict, headline, cap: null, factors: [], reasons: reason ? [reason] : [],
    fixes: fix ? [{ gain: 0, text: fix }] : [], projected: null, ai, smart, notes, signals: s,
  });

  if (s.nsfw >= NSFW_BLOCK || (s.nsfw >= NSFW_WITH_FACE && s.faceCount > 0) || gemini?.unsafe) {
    notes.push(gemini?.unsafe ? 'Gemini flagged the photo as unsafe.' : `NSFW detector ${pct(s.nsfw)}.`);
    return unrated('blocked', 'This photo can’t be rated. It looks like it breaks profile photo rules.', null, null);
  }

  // Is it a profile photo at all? It must show a real person's face.
  if (s.faceCount === 0) {
    if (s.nsfw >= NSFW_WITH_FACE) notes.push(`NSFW detector ${pct(s.nsfw)} but no face: treated as "not a profile photo".`);
    const art = labels.illustration >= 0.6;
    return unrated(
      'notprofile', art ? 'Not a profile photo: this looks like a drawing, logo or artwork.' : 'Not a profile photo: we couldn’t find a face.',
      { good: false, text: art ? 'No face found, and it looks like an illustration rather than a camera photo' : s.subjectFill > 0.05 ? 'A person is in the photo, but their face isn’t clear enough to find (covered, turned away or too small)' : 'No person or face in this image', kind: 'measured' },
      'Upload a photo of you where your face is clearly visible',
    );
  }
  if (labels.illustration >= ILLUSTRATION_GATE) {
    return unrated(
      'notprofile', 'Not a profile photo: this looks like a drawing, logo or artwork.',
      { good: false, text: `Looks like an illustration rather than a camera photo (${pct(labels.illustration)})`, kind: 'estimated' },
      'Upload a real photo of yourself',
    );
  }

  const results: Record<FactorKey, FactorResult> = {
    face: faceFactor(s),
    lighting: lightingFactor(s),
    sharpness: sharpnessFactor(s),
    expression: s.faceBox ? expressionFactor(s) : { score: 0, kind: 'measured', subs: [] },
    framing: s.faceBox ? framingFactor(s) : { score: 0, kind: 'measured', subs: [] },
    background: backgroundFactor(s),
    // shortcut: without CLIP or Gemini there is nothing to judge, so full marks and no reason line.
    authenticity: s.clip || gemini ? authenticityFactor(labels) : { score: 1, kind: 'estimated', subs: [] },
  };
  if (!s.clip && !gemini) notes.push('CLIP did not run: semantic checks (sunglasses, filters, AI-look) skipped.');
  const keys = Object.keys(WEIGHTS) as FactorKey[];
  const loss = (k: FactorKey) => WEIGHTS[k] * (1 - results[k].score) * 10;

  const raw = keys.reduce((sum, k) => sum + WEIGHTS[k] * results[k].score * 10, 0);
  const stops = hardStops(s, labels);
  const cap = stops[0] ?? null;
  const score = round1(Math.min(cap?.cap ?? 10, raw));

  const verdict: Verdict = cap || score < 5 ? 'dont' : score < 7 ? 'maybe' : 'use';

  // Why
  const reasons: Reason[] = stops.map((st) => ({ good: false, text: st.reason, kind: st.kind }));
  for (const k of keys) {
    const r = results[k];
    if (r.subs.length === 0) continue;
    const w = weakest(r);
    // A strength line only when no single input is weak, so we never praise "eyes on camera" while you look away.
    if (r.score >= STRENGTH_AT && w.value >= WEAKNESS_BELOW) reasons.push({ good: true, text: STRENGTHS[k], kind: r.kind });
    else if ((r.score < WEAKNESS_BELOW || w.value < SUB_WEAK_BELOW) && !reasons.some((x) => x.text === w.weak)) reasons.push({ good: false, text: w.weak, kind: r.kind });
  }

  // "Recent" is a note, not points: the file date can be wrong, and an old photo can still be a good photo.
  if (s.ageYears !== null && s.ageYears >= OLD_PHOTO_YEARS) reasons.push({ good: false, text: `Taken about ${Math.round(s.ageYears)} years ago, going by the file’s date: a recent photo shows you as you are now`, kind: 'measured' });

  // How to improve: factor gains, plus lifting the cap
  // factorGain = the part that raises the raw score; the rest of `gain` comes from lifting the cap.
  const fixes: (Fix & { factorGain: number; liftsCap?: boolean })[] = [];
  for (const k of keys) {
    const r = results[k];
    if (r.score < FIX_BELOW && r.subs.length) fixes.push({ gain: round1(loss(k)), factorGain: loss(k), text: weakest(r).tip });
  }
  // Every stop that holds the score down gets its tip; only lifting the lowest one adds points by itself.
  stops.forEach((st, i) => {
    if (raw > st.cap) fixes.push({ gain: i === 0 ? round1(Math.min(raw, stops[1]?.cap ?? 10) - st.cap) : 0, factorGain: 0, text: st.tip, liftsCap: i === 0 });
  });
  // Same tip from two places (e.g. face factor + "no face" cap): merge into one line.
  const merged = fixes.reduce<typeof fixes>((acc, f) => {
    const same = acc.find((x) => x.text === f.text);
    if (same) { same.gain = round1(same.gain + f.gain); same.factorGain += f.factorGain; same.liftsCap ||= f.liftsCap; } else acc.push({ ...f });
    return acc;
  }, []);
  merged.sort((a, b) => b.gain - a.gain);
  // A stop's tip stays even at zero gain (two stops with the same cap): the user must still be told.
  const shown = merged.filter((f) => f.gain >= 0.1 || stops.some((st) => st.tip === f.text));

  const top2 = shown.slice(0, 2);
  const factorGain = top2.reduce((sum, f) => sum + f.factorGain, 0);
  const capAfter = top2.some((f) => f.liftsCap) ? stops[1]?.cap ?? 10 : cap?.cap ?? 10;
  const projected = top2.length ? round1(Math.min(10, capAfter, raw + factorGain)) : null;

  const factors: Factor[] = keys.map((k) => ({ key: k, label: LABELS[k], weight: WEIGHTS[k], score: round2(results[k].score), kind: results[k].kind }));

  return {
    score, verdict, headline: headline(score, cap && raw > cap.cap ? cap : null, keys, loss), cap: cap ? { value: cap.cap, reason: cap.reason } : null,
    factors, reasons, fixes: shown.map(({ gain, text }) => ({ gain, text })),
    projected: projected !== null && projected > score ? projected : null,
    ai, smart, notes, signals: s,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const weakest = (r: FactorResult) => r.subs.reduce((a, b) => (b.value < a.value ? b : a));

function headline(score: number, cap: Stop | null, keys: FactorKey[], loss: (k: FactorKey) => number) {
  if (cap) return `Capped at ${cap.cap}: ${cap.reason.split(':')[0].replace(/\.$/, '')}.`;
  const worst = [...keys].sort((a, b) => loss(b) - loss(a)).filter((k) => loss(k) >= 0.3).slice(0, 2);
  if (!worst.length) return `${score}/10 — strong across the board.`;
  return `${score}/10 — held back mostly by ${worst.map((k) => `${LABELS[k].toLowerCase()} (−${round1(loss(k))})`).join(' and ')}.`;
}

function aiStatus(s: Signals, labels: Labels): Report['ai'] {
  if (s.aiDeclared.found) return { status: 'declared', detail: `Made with AI — declared in the file (${s.aiDeclared.detail ?? s.aiDeclared.source}).` };
  if (labels.aiLooking >= AI_LIKELY) return { status: 'likely', detail: `Looks AI-made — an estimate (${pct(labels.aiLooking)}). For Google-made images, check for SynthID in the Gemini app.` };
  return { status: 'none', detail: 'No AI markers found. This can’t prove a photo is real.' };
}

// ---------- Bonus: rank up to 3 photos ----------

export function rankReports(reports: Report[]) {
  const f = (r: Report, k: string) => r.factors.find((x) => x.key === k)?.score ?? 0;
  const order = reports
    .map((_, i) => i)
    .sort((a, b) => {
      const ra = reports[a], rb = reports[b];
      return (rb.score ?? -1) - (ra.score ?? -1) || f(rb, 'face') - f(ra, 'face') || f(rb, 'lighting') - f(ra, 'lighting');
    });

  const explanations = order.slice(0, -1).map((winner, i) => {
    const loser = order[i + 1];
    const a = reports[winner], b = reports[loser];
    if (a.score === null) return `#${i + 1} and #${i + 2} can’t be rated.`;
    if (b.score === null) return `#${i + 2} ${b.verdict === 'notprofile' ? 'isn’t a profile photo' : 'can’t be rated'}, so it comes last.`;
    if (a.score === b.score) return `#${i + 1} and #${i + 2} tie on score; #${i + 1} wins the tie-break (face visibility, then lighting).`;
    if (b.cap && !a.cap) return `#${i + 1} beats #${i + 2}: #${i + 2} is capped (${b.cap.reason.split(':')[0].replace(/\.$/, '')}).`;
    const diffs = a.factors
      .map((fa) => ({ label: fa.label.toLowerCase(), d: round1(fa.weight * (fa.score - f(b, fa.key)) * 10) }))
      .filter((x) => x.d > 0)
      .sort((x, y) => y.d - x.d)
      .slice(0, 2);
    if (!diffs.length) return `#${i + 1} edges out #${i + 2} by a hair.`;
    return `#${i + 1} beats #${i + 2} mainly on ${diffs.map((x) => `${x.label} (+${x.d})`).join(' and ')}.`;
  });
  return { order, explanations };
}
