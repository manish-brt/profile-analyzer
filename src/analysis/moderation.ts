// NSFWJS moderation, fully on-device.

import * as tf from '@tensorflow/tfjs';
import * as nsfwjs from 'nsfwjs';

let model: Promise<nsfwjs.NSFWJS> | undefined;
export function loadModeration() {
  model ??= tf.ready().then(() => nsfwjs.load('MobileNetV2'));
  model.catch(() => { model = undefined; }); // a failed download must not block the next try
  return model;
}

/** Max of Porn / Hentai. "Sexy" is left out on purpose: swimwear and gym photos are normal on dating apps. */
export async function nsfwScore(canvas: HTMLCanvasElement): Promise<number> {
  const preds = await (await loadModeration()).classify(canvas);
  return Math.max(0, ...preds.filter((p) => p.className === 'Porn' || p.className === 'Hentai').map((p) => p.probability));
}
