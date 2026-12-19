import { describe, expect, it } from 'vitest';
import { captureAgeYears, scanProvenance } from './provenance';

const JPEG_START = [0xff, 0xd8];
const SOS = [0xff, 0xda];
const enc = (s: string) => [...new TextEncoder().encode(s)];
const file = (...parts: number[][]) => new Uint8Array(parts.flat()).buffer;
const png = (...chunks: string[]) => file([0x89], enc('PNG\r\n\x1a\n'), ...chunks.map(enc));

describe('scanProvenance', () => {
  it('flags XMP with the IPTC AI source type', () => {
    const xmp = '<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>';
    expect(scanProvenance(file(JPEG_START, enc(xmp), SOS))).toMatchObject({ found: true, source: 'iptc' });
  });

  it('flags a C2PA manifest that carries the AI source type', () => {
    const r = scanProvenance(file(JPEG_START, enc('jumb c2pa c2pa.actions digitalSourceType compositeWithTrainedAlgorithmicMedia'), SOS));
    expect(r).toMatchObject({ found: true, source: 'c2pa' });
  });

  it('does NOT flag a camera C2PA manifest without the AI source type', () => {
    const r = scanProvenance(file(JPEG_START, enc('jumb c2pa c2pa.actions c2pa.created digitalCapture'), SOS));
    expect(r.found).toBe(false);
    expect(r.detail).toMatch(/C2PA/);
  });

  it('flags a Stable Diffusion PNG parameters chunk', () => {
    const r = scanProvenance(png('\x00\x00\x00\x20tEXtparameters\x00a portrait, Steps: 30', '\x00\x00\x00\x10IDAT....'));
    expect(r).toMatchObject({ found: true, source: 'generator-tag' });
  });

  it('flags a generator name in metadata', () => {
    expect(scanProvenance(file(JPEG_START, enc('Software\x00Midjourney v7'), SOS)).found).toBe(true);
  });

  it('reads metadata that comes after an EXIF thumbnail with its own SOS', () => {
    const seg = (d: number[]) => [0xff, 0xe1, (d.length + 2) >> 8, (d.length + 2) & 255, ...d];
    const exif = seg([...enc('Exif\x00\x00'), ...JPEG_START, ...SOS, 1, 2]);
    expect(scanProvenance(file(JPEG_START, exif, seg(enc('<xmp:CreatorTool>Midjourney</xmp:CreatorTool>')), SOS)).found).toBe(true);
  });

  it('ignores generator names inside image data (after SOS)', () => {
    expect(scanProvenance(file(JPEG_START, enc('Exif'), SOS, enc('Midjourney'))).found).toBe(false);
  });

  it('plain JPEG is not flagged', () => {
    expect(scanProvenance(file(JPEG_START, enc('Exif\x00\x00Canon EOS'), SOS, [1, 2, 3])).found).toBe(false);
  });
});

describe('captureAgeYears', () => {
  const now = Date.UTC(2026, 11, 19);
  it('uses the earliest date in the file (taken, not last edited)', () => {
    expect(captureAgeYears(file(JPEG_START, enc('Exif\x00\x002026:12:01 10:00:00\x002022:12:19 09:30:00'), SOS), now)).toBe(4);
  });
  it('gives null with no date, a future date or a nonsense date', () => {
    expect(captureAgeYears(file(JPEG_START, enc('Exif'), SOS), now)).toBeNull();
    expect(captureAgeYears(file(JPEG_START, enc('2031:01:01 00:00:00 0000:00:00 00:00:00'), SOS), now)).toBeNull();
  });
});
