// Plain canvas pixel maths: blur, clipping, contrast, backlight, background clutter.

import type { Box } from '../../shared/types';

export interface PixelResult {
  blurFace: number;
  blurImage: number;
  clipHigh: number;
  clipLow: number;
  contrastFace: number;
  backlitRatio: number;
  subjectFill: number;
  bgClutter: number;
}

const EDGE_THRESHOLD = 60; // Sobel magnitude that counts as an "edge"
const CELL = 32; // issue-overlay grid cell, in pixels

/** Coarse map of where problems are, for drawing on the photo. Stays in the browser. */
export interface IssueGrid {
  cols: number;
  rows: number;
  clipped: Uint8Array; // 1 = mostly blown-out or crushed pixels
  busy: Uint8Array; // 1 = busy background
}

export function measurePixels(
  img: ImageData,
  face: Box | null,
  seg: { mask: Float32Array; width: number; height: number },
): PixelResult & { grid: IssueGrid } {
  const { width: W, height: H, data } = img;
  const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
  const cellOf = (x: number, y: number) => Math.floor(y / CELL) * cols + Math.floor(x / CELL);
  const cellN = new Uint16Array(cols * rows), cellClip = new Uint16Array(cols * rows);
  const cellBg = new Uint16Array(cols * rows), cellEdge = new Uint16Array(cols * rows);

  // Person mask resampled to image size.
  const person = (x: number, y: number) =>
    seg.mask[Math.floor((y * seg.height) / H) * seg.width + Math.floor((x * seg.width) / W)] >= 0.5;
  // Clipping counts on the person only: a pure white or black backdrop is not bad light. No person found: whole image.
  const anyPerson = seg.mask.some((v) => v >= 0.5);

  const lum = new Float32Array(W * H);
  let high = 0, low = 0, clipN = 0;
  for (let i = 0; i < W * H; i++) {
    const y = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    lum[i] = y;
    const px = i % W, py = Math.floor(i / W);
    const c = cellOf(px, py);
    cellN[c]++;
    if (anyPerson && !person(px, py)) continue;
    clipN++;
    if (y >= 250) { high++; cellClip[c]++; }
    else if (y <= 5) { low++; cellClip[c]++; }
  }

  const faceRect = face
    ? { x0: Math.floor(face.x * W), y0: Math.floor(face.y * H), x1: Math.ceil((face.x + face.w) * W), y1: Math.ceil((face.y + face.h) * H) }
    : null;

  // Face stats
  let faceSum = 0, faceSq = 0, faceN = 0;
  if (faceRect) {
    for (let y = faceRect.y0; y < faceRect.y1; y++)
      for (let x = faceRect.x0; x < faceRect.x1; x++) {
        const v = lum[y * W + x];
        faceSum += v; faceSq += v * v; faceN++;
      }
  }
  const faceMean = faceN ? faceSum / faceN : 0;

  // Background stats + Sobel edge density on background pixels only
  let bgSum = 0, bgN = 0, personN = 0, bgEdges = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (person(x, y)) { personN++; continue; }
      const i = y * W + x;
      const c = cellOf(x, y);
      bgSum += lum[i]; bgN++; cellBg[c]++;
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1) {
        const gx = lum[i - W + 1] + 2 * lum[i + 1] + lum[i + W + 1] - lum[i - W - 1] - 2 * lum[i - 1] - lum[i + W - 1];
        const gy = lum[i + W - 1] + 2 * lum[i + W] + lum[i + W + 1] - lum[i - W - 1] - 2 * lum[i - W] - lum[i - W + 1];
        if (Math.hypot(gx, gy) > EDGE_THRESHOLD) { bgEdges++; cellEdge[c]++; }
      }
    }
  const bgMean = bgN ? bgSum / bgN : faceMean;

  const grid: IssueGrid = { cols, rows, clipped: new Uint8Array(cols * rows), busy: new Uint8Array(cols * rows) };
  for (let c = 0; c < cols * rows; c++) {
    grid.clipped[c] = cellClip[c] > cellN[c] * 0.5 ? 1 : 0;
    grid.busy[c] = cellBg[c] > cellN[c] * 0.8 && cellEdge[c] > cellBg[c] * 0.22 ? 1 : 0;
  }

  return {
    blurFace: faceRect ? laplacianVariance(lum, W, faceRect) : 0,
    blurImage: laplacianVariance(lum, W, { x0: 0, y0: 0, x1: W, y1: H }),
    clipHigh: high / clipN,
    clipLow: low / clipN,
    contrastFace: faceN ? Math.sqrt(faceSq / faceN - faceMean * faceMean) : 0,
    backlitRatio: faceN && bgMean > 0 ? faceMean / bgMean : 1,
    subjectFill: personN / (W * H),
    bgClutter: bgN ? bgEdges / bgN : 0,
    grid,
  };
}

/** Variance of the 4-neighbour Laplacian: low = blurry. */
function laplacianVariance(lum: Float32Array, W: number, r: { x0: number; y0: number; x1: number; y1: number }) {
  let sum = 0, sq = 0, n = 0;
  const H = lum.length / W;
  for (let y = Math.max(1, r.y0); y < Math.min(H - 1, r.y1); y++)
    for (let x = Math.max(1, r.x0); x < Math.min(W - 1, r.x1); x++) {
      const i = y * W + x;
      const v = lum[i - 1] + lum[i + 1] + lum[i - W] + lum[i + W] - 4 * lum[i];
      sum += v; sq += v * v; n++;
    }
  return n ? sq / n - (sum / n) ** 2 : 0;
}
