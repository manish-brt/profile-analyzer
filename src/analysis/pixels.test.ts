import { describe, expect, it } from 'vitest';
import { measurePixels } from './pixels';

const W = 128, H = 128; // several 32 px grid cells, some fully background
/** Tiny hand-made image: lum(x, y) gives the grey level of each pixel. */
const image = (lum: (x: number, y: number) => number) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, v = lum(x, y);
      data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
    }
  return { width: W, height: H, data, colorSpace: 'srgb' } as ImageData;
};
/** Person mask: the middle third of columns is "person", the rest is background. */
const seg = { width: W, height: H, mask: Float32Array.from({ length: W * H }, (_, i) => (i % W >= W / 3 && i % W < (2 * W) / 3 ? 1 : 0)) };
const noPerson = { width: W, height: H, mask: new Float32Array(W * H) };
const face = { x: 0.375, y: 0.25, w: 0.25, h: 0.25 };

describe('measurePixels', () => {
  it('an all-white image is fully blown out', () => {
    const r = measurePixels(image(() => 255), null, noPerson);
    expect(r.clipHigh).toBe(1);
    expect(r.clipLow).toBe(0);
    expect(r.grid.clipped.every((c) => c === 1)).toBe(true);
  });

  it('a white backdrop behind a well-lit person is not blown out', () => {
    const r = measurePixels(image((x) => (x >= W / 3 && x < (2 * W) / 3 ? 128 : 255)), face, seg);
    expect(r.clipHigh).toBe(0);
    expect(r.grid.clipped.some(Boolean)).toBe(false);
  });

  it('flat grey is "blurry" (no detail); a checkerboard is sharp', () => {
    expect(measurePixels(image(() => 128), null, noPerson).blurImage).toBe(0);
    expect(measurePixels(image((x, y) => ((x + y) % 2 ? 40 : 200)), null, noPerson).blurImage).toBeGreaterThan(1000);
  });

  it('measures contrast and backlight inside the face box only', () => {
    // Face area dark with stripes, background bright and flat.
    const r = measurePixels(image((x, y) => (x >= W * 0.375 && x < W * 0.625 && y >= H * 0.25 && y < H * 0.5 ? (x % 2 ? 40 : 80) : 220)), face, seg);
    expect(r.contrastFace).toBeCloseTo(20, 0);
    expect(r.backlitRatio).toBeLessThan(0.4); // face much darker than background
    expect(r.subjectFill).toBeCloseTo(1 / 3, 1);
  });

  it('flags a busy background but not a plain one', () => {
    const busyBg = measurePixels(image((x, y) => (x >= W / 3 && x < (2 * W) / 3 ? 128 : (x + y) % 4 < 2 ? 30 : 220)), null, seg);
    const plainBg = measurePixels(image(() => 128), null, seg);
    expect(busyBg.bgClutter).toBeGreaterThan(0.3);
    expect(busyBg.grid.busy.some(Boolean)).toBe(true);
    expect(plainBg.bgClutter).toBe(0);
    expect(plainBg.grid.busy.some(Boolean)).toBe(false);
  });
});
