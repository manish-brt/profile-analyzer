// MediaPipe Selfie Segmenter: which pixels are the person, which are background.

import { ImageSegmenter } from '@mediapipe/tasks-vision';
import { visionFileset } from './face';

const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';

let segmenter: Promise<ImageSegmenter> | undefined;
export function loadSegmenter() {
  segmenter ??= visionFileset().then((fs) =>
    ImageSegmenter.createFromOptions(fs, {
      baseOptions: { modelAssetPath: MODEL },
      runningMode: 'IMAGE',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    }),
  );
  segmenter.catch(() => { segmenter = undefined; }); // a failed download must not block the next try
  return segmenter;
}

/** Person probability per pixel, same size as the canvas. */
export async function segmentPerson(canvas: HTMLCanvasElement): Promise<{ mask: Float32Array; width: number; height: number }> {
  const result = (await loadSegmenter()).segment(canvas);
  const m = result.confidenceMasks![0];
  const out = { mask: m.getAsFloat32Array().slice(), width: m.width, height: m.height };
  result.close();
  return out;
}
