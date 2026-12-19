// Layer 1 of the AI check (design §6.1): does the FILE declare it was made by AI?
// Must run on the original bytes, before the canvas re-encode wipes metadata.
// shortcut: presence only, the C2PA signature is not verified; use @contentauth/c2pa-web if that matters.

import type { AiDeclared } from '../../shared/types';

// IPTC digital source types for generative AI. Written into XMP and into C2PA manifests
// (CBOR keeps text as raw UTF-8, so one byte scan finds both).
const IPTC_AI = /compositeWithTrainedAlgorithmicMedia|trainedAlgorithmicMedia/;
// Stable Diffusion (A1111) and ComfyUI write their settings into PNG text chunks.
const PNG_GEN_CHUNK = /(?:tEXt|iTXt)(parameters|prompt|workflow)\x00/;
// Generator names in Software / CreatorTool. Only long names: short ones match random bytes.
const GENERATOR = /Midjourney|DALL[·\-]?E|Adobe Firefly|Stable Diffusion|NovelAI|Leonardo\.Ai|Ideogram|Google Imagen/i;

export function scanProvenance(buffer: ArrayBuffer): AiDeclared {
  const bytes = new Uint8Array(buffer);
  const text = new TextDecoder('latin1').decode(bytes);
  const meta = text.slice(0, metadataEnd(bytes, text));

  const iptc = text.match(IPTC_AI);
  if (iptc) {
    const inC2pa = /c2pa/.test(text);
    return { found: true, source: inC2pa ? 'c2pa' : 'iptc', detail: `${inC2pa ? 'C2PA' : 'IPTC'}: ${iptc[0]}` };
  }
  const chunk = meta.match(PNG_GEN_CHUNK);
  if (chunk) return { found: true, source: 'generator-tag', detail: `PNG "${chunk[1]}" chunk from an image generator` };
  const gen = meta.match(GENERATOR);
  if (gen) return { found: true, source: 'generator-tag', detail: `made with ${gen[0]}` };

  // A C2PA manifest alone is not a flag: phones and cameras sign real photos too.
  return { found: false, detail: /c2pa/.test(meta) ? 'C2PA credentials present, no AI source type' : undefined };
}

/** End of the metadata region: JPEG start-of-scan or PNG first IDAT; whole file otherwise (WebP). */
function metadataEnd(bytes: Uint8Array, text: string): number {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    // Walk segment by segment: a thumbnail inside EXIF has its own start-of-scan bytes.
    let i = 2;
    while (i + 3 < bytes.length && bytes[i] === 0xff && bytes[i + 1] !== 0xda) i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
    // Damaged or odd file with no clean segment chain: fall back to the next start-of-scan bytes.
    for (; i < bytes.length - 1; i++) if (bytes[i] === 0xff && bytes[i + 1] === 0xda) return i;
  }
  if (bytes[0] === 0x89 && text.startsWith('PNG', 1)) {
    const idat = text.indexOf('IDAT');
    if (idat > 0) return idat;
  }
  return text.length;
}

const YEAR_MS = 365.25 * 24 * 3600 * 1000;
const EXIF_DATE = /(\d{4}):(\d{2}):(\d{2}) \d{2}:\d{2}:\d{2}/g;

/**
 * Years since the photo was taken, from the EXIF capture date; null when the file has none
 * (screenshots, edited copies and chat apps strip it), so "no date" is never held against a photo.
 * shortcut: reads only the first 128 KB, where JPEG keeps EXIF; a PNG or WebP with EXIF at the end gives null. Parse EXIF tags properly if that matters.
 */
export function captureAgeYears(buffer: ArrayBuffer, now: number): number | null {
  const head = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 131072)));
  // A file holds several dates (taken, digitised, last edited): the earliest valid one is the capture.
  const times = [...head.matchAll(EXIF_DATE)]
    .map((m) => Date.UTC(+m[1], +m[2] - 1, +m[3]))
    .filter((t) => t > Date.UTC(1990, 0, 1) && t <= now);
  return times.length ? Math.round(((now - Math.min(...times)) / YEAR_MS) * 10) / 10 : null;
}
