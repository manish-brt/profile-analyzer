// Types shared by the browser (which measures) and the server (which scores).

export type Mode = 'private' | 'smart';

/** Semantic labels. Each value is a probability 0–1 that the label is true. */
export const LABEL_KEYS = [
  'sunglasses',
  'faceCovered',
  'mirrorSelfie',
  'carSelfie',
  'heavyFilter',
  'screenshot',
  'aiLooking',
  'illustration',
] as const;
export type LabelKey = (typeof LABEL_KEYS)[number];
export type Labels = Record<LabelKey, number>;

export interface Box {
  x: number; // left, 0–1
  y: number; // top, 0–1
  w: number;
  h: number;
}

export interface AiDeclared {
  found: boolean;
  source?: 'c2pa' | 'iptc' | 'generator-tag';
  detail?: string;
}

/** Everything the browser measures. Numbers and labels only, never pixels. */
export interface Signals {
  width: number; // original pixel size
  height: number;
  faceCount: number; // people in the same plane as the main face
  bgFaceCount: number; // smaller faces: people in the background
  faceBox: Box | null;
  faceHeightRatio: number;
  yaw: number; // degrees
  pitch: number;
  smile: number; // 0–1
  eyesOpen: number; // 0–1
  gazeOff: number; // 0–1
  blurFace: number; // variance of Laplacian
  blurImage: number;
  clipHigh: number; // fraction of the person's pixels blown out (whole image when no person)
  clipLow: number; // same, crushed to black
  contrastFace: number; // std-dev of luminance in face crop
  backlitRatio: number; // face mean / background mean luminance
  subjectFill: number; // person mask area / image area
  bgClutter: number; // edge density in background, 0–1
  nsfw: number; // 0–1
  clip: Labels | null; // null when CLIP could not run
  aiDeclared: AiDeclared;
  ageYears: number | null; // years since the capture date in the file; null when the file has none
}

/** Gemini's answer (Smart mode). Booleans with confidence, no appearance fields. */
export interface GeminiLabels {
  faceCount: number;
  unsafe: boolean;
  labels: Record<LabelKey, { present: boolean; confidence: number }>;
}

export type Verdict = 'use' | 'maybe' | 'dont' | 'blocked' | 'notprofile';
export type Kind = 'measured' | 'estimated';

export interface Factor {
  key: string;
  label: string;
  weight: number;
  score: number; // 0–1
  kind: Kind;
}

export interface Reason {
  good: boolean;
  text: string;
  kind: Kind;
}

export interface Fix {
  gain: number; // points this fix could add
  text: string;
}

export interface Report {
  score: number | null; // null when blocked by moderation
  verdict: Verdict;
  headline: string;
  cap: { value: number; reason: string } | null;
  factors: Factor[];
  reasons: Reason[];
  fixes: Fix[];
  projected: number | null; // score after the top 2 fixes
  ai: { status: 'declared' | 'likely' | 'none'; detail: string };
  smart: 'off' | 'on' | 'unavailable' | 'limited'; // limited = Smart rate limit reached, scored on-device
  notes: string[]; // reconciliation decisions, shown in the raw signals panel
  signals: Signals;
}

export interface AnalyzeRequest {
  mode: Mode;
  photos: { signals: Signals; image?: string }[]; // image = base64 JPEG, Smart mode only
}

export interface AnalyzeResponse {
  reports: Report[];
  ranking?: { order: number[]; explanations: string[] };
}
