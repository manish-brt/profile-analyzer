# DatePe Profile Photo Analyzer

Upload a profile photo and get a verdict, a score out of 10, the reasons behind it, and fixes ranked by the points they add. Compare mode ranks 2 or 3 photos and explains the order.

The app rates photo quality and presentation only. It never judges looks, age, gender, skin tone or body.

## Run

Needs Node 22.9 or newer.

```bash
npm install
```

```bash
npm run dev
```

The web app opens on http://localhost:5173 and the API runs on port 3001.

```bash
npm test
```

Production-style run (one server for the app and the API, on http://localhost:3001):

```bash
npm run build && npm start
```

### Settings

All optional. Copy `server/.env.example` to `server/.env`.

| Name | What it does | Default |
|---|---|---|
| `GEMINI_API_KEY` | Turns on Smart mode. Without it the Smart switch is disabled. | none |
| `GEMINI_MODEL` | Comma-separated list. The next model is tried when one is busy, rate-limited or missing. | `gemini-3.5-flash-lite,gemini-3.5-flash` |
| `API_PORT` | Port of the API server. | `3001` |

## Two modes

- **Private (default).** Every check runs in the browser. The server receives numbers only, never the photo.
- **Smart.** A 768 px copy of the photo also goes to Google Gemini for yes/no labels (sunglasses, covered face, mirror selfie, and so on). The copy is held in memory for that request and is never stored or logged. If Gemini fails or takes over 12 seconds, the app falls back to the Private result and says so.

Models download from public CDNs on the first visit and are cached by the browser. CLIP is the largest (about 150 MB), so the first scan is slower and the scan panel says so. If CLIP is not ready within 20 seconds, the photo is scored without its label checks and the report says so. A model download that fails is tried again on the next photo.

## How a photo is scored

1. **The browser measures** ([src/analysis/](src/analysis/)): face position, head angle and expression (MediaPipe), person mask (MediaPipe), blur, clipping, contrast, backlight and background clutter (plain pixel maths), unsafe content (NSFWJS), semantic labels (CLIP, in a Web Worker), and from the file metadata: AI markers and the capture date.
2. **The server scores** ([server/scoring.ts](server/scoring.ts)): pure functions turn those numbers into a report. Every rule and threshold is in this one file.

Seven factors make the score:

| Factor | Weight |
|---|---|
| Face visibility | 25% |
| Lighting | 15% |
| Sharpness | 15% |
| Expression | 15% |
| Framing | 10% |
| Background | 10% |
| Authenticity | 10% |

Hard stops cap the score whatever the factors say:

| Problem | Cap |
|---|---|
| The file declares it was made by AI | 2 |
| More than one person in the foreground | 4 |
| Short side under 400 px | 4 |
| Sunglasses | 5 |
| Face covered | 5 |

Verdict: 7 or more is "Use it", 5 to 6.9 is "Could work", under 5 or any hard stop is "Don't use". A photo with no face, or one that looks like a drawing, is "Not a profile photo" and gets no score. Unsafe content is blocked with no score.

Each reason is tagged *measured* (from pixels or the face detector) or *estimated* (from a label model). Fixes show the points they would add, and the report projects the score after the top two.

A photo whose file says it was taken 2 or more years ago gets a note that a recent photo is better. The score does not change, and a photo with no date in the file is never marked down.

Lighting uses clipping and contrast on the person, not absolute brightness, so darker skin is not marked as underexposed and a plain white or black backdrop is not marked as bad light.

## Where things are

- [server/scoring.ts](server/scoring.ts): weights, ramps, hard stops, verdict, reasons, fixes, ranking.
- [server/validate.ts](server/validate.ts): checks the request before scoring. The browser is not trusted.
- [server/gemini.ts](server/gemini.ts): Smart mode labels, with the model fallback list and answer validation.
- [src/analysis/](src/analysis/): the on-device detectors and the pipeline that runs them.
- [src/components/](src/components/): the UI.
- [shared/types.ts](shared/types.ts): the types the browser and server share.
- Research behind the weights: [docs/research-notes.md](docs/research-notes.md).
- Design: [docs/superpowers/specs/2026-12-19-profile-analyzer-design.md](docs/superpowers/specs/2026-12-19-profile-analyzer-design.md). UI tokens: the `@theme` block in [src/index.css](src/index.css) (DatePe theme: Poppins, red #D64545, near-black #232323).

## Known limits

- The AI check reads what the file declares (C2PA, IPTC, generator tags). It does not verify the C2PA signature, and it cannot prove a photo is real.
- The unsafe-content check runs in the browser, so the server trusts that number. Fine for rating your own photo; not a moderation gate.
- Private mode flags nudity only. Smart mode also asks Gemini about graphic violence, weapons, drugs and hate symbols.
- Smart mode is rate-limited in memory: 20 photos per IP per hour and 300 per day per server instance. Over the limit, the photo is scored on-device and the UI says so. The counts reset when the server restarts.
- The photo-age note reads the capture date from the first 128 KB of the file, where JPEG keeps it. A PNG or WebP with the date stored at the end gets no note, and a wrong camera clock gives a wrong age.
- HEIC photos are refused with a message; convert to JPEG first. The file picker lists only JPEG, PNG and WebP, which lets iPhones hand over a JPEG copy instead (not tested on a device).
- A first scan that finishes before CLIP has downloaded skips the sunglasses, covered-face, filter and AI-look checks. Scan the photo again once the download bar is gone to get them.
- In Compare, a file that cannot be used is left out and the others are kept.

## Handing in

Zip only tracked files, so `node_modules`, `dist` and `server/.env` stay out. Commit first, then:

```bash
git archive -o profile-analyzer.zip HEAD
```
