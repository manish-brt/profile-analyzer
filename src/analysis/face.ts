// MediaPipe Face Landmarker: where the face is (detection only, never who it is),
// head angle and expression blendshapes.

import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Box } from '../../shared/types';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm'; // must match the exact version in package.json
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
// A face counts as a second person when it is at least this share of the main face's area;
// smaller ones are people in the background.
const SAME_PLANE = 0.35;
const MIN_FACE_AREA = 0.0005; // below this it is noise

let fileset: ReturnType<typeof FilesetResolver.forVisionTasks> | undefined;
export const visionFileset = () => (fileset ??= FilesetResolver.forVisionTasks(WASM));

let landmarker: Promise<FaceLandmarker> | undefined;
export function loadFace() {
  landmarker ??= visionFileset().then(async (fs) => {
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'IMAGE' as const,
      numFaces: 6,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    return FaceLandmarker.createFromOptions(fs, options('GPU')).catch(() => FaceLandmarker.createFromOptions(fs, options('CPU')));
  });
  landmarker.catch(() => { landmarker = undefined; }); // a failed download must not block the next try
  return landmarker;
}

export interface FaceResult {
  faceCount: number;
  bgFaceCount: number;
  faceBox: Box | null;
  otherBoxes: Box[]; // second people and background faces, for the issue overlay
  yaw: number;
  pitch: number;
  smile: number;
  eyesOpen: number;
  gazeOff: number;
}

export async function detectFace(canvas: HTMLCanvasElement): Promise<FaceResult> {
  const result = (await loadFace()).detect(canvas);
  const faces = result.faceLandmarks
    .map((pts, i) => {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const x = Math.max(0, Math.min(...xs)), y = Math.max(0, Math.min(...ys));
      const box = { x, y, w: Math.min(1, Math.max(...xs)) - x, h: Math.min(1, Math.max(...ys)) - y };
      return { i, box, area: box.w * box.h };
    })
    .filter((f) => f.area >= MIN_FACE_AREA)
    .sort((a, b) => b.area - a.area);

  if (!faces.length) return { faceCount: 0, bgFaceCount: 0, faceBox: null, otherBoxes: [], yaw: 0, pitch: 0, smile: 0, eyesOpen: 0, gazeOff: 0 };

  const main = faces[0].i;
  const people = faces.filter((f) => f.area >= faces[0].area * SAME_PLANE);
  const shape = Object.fromEntries(result.faceBlendshapes[main].categories.map((c) => [c.categoryName, c.score]));
  const avg = (...names: string[]) => names.reduce((s, n) => s + (shape[n] ?? 0), 0) / names.length;

  // 4×4 column-major transform; rotation part gives head angles.
  const m = result.facialTransformationMatrixes[main].data;
  const deg = (r: number) => (r * 180) / Math.PI;

  return {
    faceCount: people.length,
    bgFaceCount: faces.length - people.length,
    faceBox: faces[0].box,
    otherBoxes: faces.slice(1).map((f) => f.box),
    yaw: deg(Math.asin(Math.max(-1, Math.min(1, -m[2])))),
    pitch: deg(Math.atan2(m[6], m[10])),
    smile: avg('mouthSmileLeft', 'mouthSmileRight'),
    eyesOpen: 1 - avg('eyeBlinkLeft', 'eyeBlinkRight'),
    gazeOff: Math.max(
      ...['eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeLookDownLeft', 'eyeLookDownRight'].map((n) => shape[n] ?? 0),
    ),
  };
}
