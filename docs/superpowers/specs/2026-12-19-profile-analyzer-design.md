# DatePe Profile Photo Analyzer — Design

Date: 2026-12-19
Status: Draft for approval

## 1. Intent

A DatePe hiring assignment (24 hours). A user uploads one profile photo and gets:

1. Verdict: use it / could work / don't use.
2. Likeability rating out of 10 (photo quality and presentation only).
3. Why: specific strengths and weaknesses, each tied to something measured.
4. How to improve: concrete fixes, ordered by how many points each would add.

Bonus: upload 3 photos of the same user, rate each, rank them, explain the order.

The project must also let the candidate explain every line in a 30–45 minute call and make a live change without AI. So the code must be small, readable, and the scoring logic must live in one obvious place.

## 2. Goals, non-goals, anti-goals

Goals
- All four outputs plus the 3-photo bonus, end to end.
- Privacy first: a Private mode where the photo never leaves the browser.
- Our own rules decide the score. Models only supply signals.
- Fast: first result in under ~3 s in Private mode after models are cached.
- Flag AI-generated photos (catfish risk): reliable when the file declares it, a rough estimate otherwise (§6.1).
- Polished DatePe-style frontend: upload, staged loading, clear rating, reasons, fixes.
- Small codebase that one person can defend line by line.

Non-goals
- Login, database, deployment (brief says not needed).
- Mobile app. Web only.
- Training or fine-tuning any model.

Anti-goals (failure even if it "works")
- Rating a person's looks, age, gender, skin tone, body or identity.
- Face recognition or identity claims of any kind.
- A thin wrapper that prints whatever an AI API returns.
- Storing or logging user photos anywhere.
- Heavy local installs (no Ollama, no OpenCV/Python ML stack, no multi-GB models).

## 3. Constraints

- Free API keys only (Gemini free tier).
- No heavy model downloads on the developer machine. Browser-cached models are fine (CLIP ~90 MB accepted).
- Stack matches DatePe's hiring stack (React / Node).
- 24-hour build window.

## 4. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| Cloud vision model does everything | Fastest to build; fails "don't just call an AI"; photo always leaves device | Rejected |
| Local VLM via Ollama (Qwen2.5-VL / Gemma 3) | Fully private and smart; multi-GB install on dev machine | Rejected (no heavy downloads) |
| OpenCV.js in browser | ~8–10 MB WASM for maths canvas does in ~50 lines; no expression data | Rejected |
| Python backend doing image maths (OpenCV/MediaPipe server-side) | Good maths ecosystem; photo must upload, breaks Private mode, heavy installs | Rejected |
| Gemini Nano in Chrome / SmolVLM in browser | Needs 22 GB disk + strong GPU / WebGPU-only and weak | Rejected (demo risk) |
| ML Kit | iOS/Android only, no web | Rejected |
| **Light browser stack + optional cloud "Smart mode", Node backend for scoring** | Private by default, small, defensible; semantic signals rougher in Private mode | **Chosen** |

## 5. Architecture

```
Browser (Vite + React + TS + Tailwind)
  ├─ Upload -> provenance scan on ORIGINAL bytes (C2PA / IPTC / generator tags)
  ├─ Client-side resize/re-encode (strips EXIF/GPS)
  ├─ Local analysis (all on-device)
  │    ├─ MediaPipe Face Landmarker  -> face count, box, landmarks, blendshapes, head pose
  │    ├─ MediaPipe Selfie Segmenter -> person/background mask
  │    ├─ Canvas pixel maths         -> blur, exposure, contrast, resolution, aspect, bg clutter
  │    ├─ NSFWJS                      -> moderation
  │    └─ CLIP (Transformers.js, Web Worker) -> zero-shot labels
  │  => Signals object (numbers + labels only)
  └─ POST /api/analyze { mode, signals[], images?[] }

Server (Express, TypeScript, single process)
  ├─ scoring.ts  -> pure function: Signals -> Report (weights, caps, verdict, reasons, fixes)
  ├─ gemini.ts   -> Smart mode only: image -> structured yes/no labels
  ├─ reconcile   -> merge Gemini labels with local signals (local wins on measurable facts)
  └─ returns Report[] (+ ranking for bonus)
```

Why scoring runs on the server even though signals are local: it gives the brief's "backend/API", keeps the Gemini key off the client, and puts all defendable logic in one file. In Private mode only numbers are sent, never the image.

### Proposed file layout

```
shared/types.ts            Signals, Report, Factor, Mode types (used by both sides)
server/index.ts            Express app, POST /api/analyze, input validation
server/scoring.ts          weights, factor functions, caps, verdict, reasons, fixes
server/gemini.ts           Gemini call with JSON schema, timeout, fallback
server/scoring.test.ts     Vitest: fixture signals -> expected scores/verdicts
src/App.tsx                single page, mode toggle, single vs compare views
src/analysis/index.ts      runs all detectors, builds Signals
src/analysis/face.ts       MediaPipe Face Landmarker
src/analysis/segment.ts    MediaPipe Selfie Segmenter
src/analysis/pixels.ts     blur, exposure, contrast, clutter maths
src/analysis/moderation.ts NSFWJS
src/analysis/provenance.ts AI-provenance byte scan of the original file (§6.1)
src/analysis/clip.worker.ts CLIP zero-shot in a Web Worker
src/components/*           Uploader, Loader, ScoreRing, VerdictChip, FactorBars, Reasons, Fixes, CompareView, SignalsPanel
```

## 6. Signals (measured in the browser)

If no face is found, the detector runs again on a crop of the top of the person the segmenter found, because the detector shrinks the whole image to a small square and full-body faces vanish. Transparent pixels are filled white before measuring.

All images are first resized so the long side is 1024 px and re-encoded via canvas (this drops EXIF/GPS metadata). Original pixel dimensions are recorded before resizing.

| Signal | Source | Definition |
|---|---|---|
| `width`, `height` | file | original pixel size |
| `faceCount` | MediaPipe | faces at least 35% of the main face's area (same plane as you) |
| `bgFaceCount` | MediaPipe | smaller faces: people in the background (lowers Background) |
| `faceBox` | MediaPipe | main face box, normalised 0–1 |
| `faceHeightRatio` | MediaPipe | face box height / image height |
| `yaw`, `pitch` | MediaPipe transformation matrix | head angle in degrees |
| `smile` | blendshapes | mean of `mouthSmileLeft`, `mouthSmileRight` |
| `eyesOpen` | blendshapes | 1 − mean of `eyeBlinkLeft`, `eyeBlinkRight` |
| `gazeOff` | blendshapes | max of `eyeLookOut*`/`eyeLookIn*`/`eyeLookUp*`/`eyeLookDown*` |
| `blurFace`, `blurImage` | pixels | variance of Laplacian on greyscale (face crop and whole image) |
| `clipHigh`, `clipLow` | pixels | % of pixels ≥ 250 / ≤ 5 luminance |
| `contrastFace` | pixels | std-dev of luminance in face crop |
| `backlitRatio` | pixels | face mean luminance / background mean luminance |
| `subjectFill` | segmenter | person mask area / image area |
| `bgClutter` | pixels + mask | Sobel edge density in background pixels only |
| `nsfw` | NSFWJS | max of Porn / Hentai / Sexy probabilities |
| `clip` | CLIP | probabilities for label set below |
| `ageYears` | EXIF capture date | years since the photo was taken, or null; 2+ years adds a note, never points |
| `aiDeclared` | provenance scan | `{ found: boolean, source: "c2pa" \| "iptc" \| "generator-tag", detail: string }` |

CLIP label set (zero-shot, each scored against its own negative):
sunglasses on, face covered (mask/hand/hat shadow), group photo, mirror selfie, car selfie, heavy filter/edited, screenshot of a photo, cartoon/AI-looking, illustration/logo. (Background clutter is measured, not labelled.)

### 6.1 AI-generated check

Three layers, strongest first. Only layer 1 is treated as fact.

**Layer 1 — Declared provenance (measured, Private mode, ~1 ms).**
Runs on the original file bytes *before* resize, because the canvas re-encode deletes all metadata. A plain byte scan, no library:
- IPTC digital source type URI `trainedAlgorithmicMedia` or `compositeWithTrainedAlgorithmicMedia`. This string appears in XMP and inside C2PA manifests (CBOR stores text as raw UTF-8), so one scan covers both. Google (Gemini/Imagen), OpenAI, Adobe Firefly, Meta and others write it.
- C2PA manifest present (`c2pa` JUMBF label) *with* the AI source type above. A C2PA manifest alone is not a flag: phones such as Pixel and some cameras sign real photos too.
- Generator tags: PNG text chunks `parameters` (Stable Diffusion / A1111) or `prompt`/`workflow` (ComfyUI); EXIF/XMP `Software`/`CreatorTool` matching a short list (Midjourney, DALL·E, Firefly, Stable Diffusion, Leonardo, etc.).

Limits, stated in the UI: the C2PA signature is not verified (shortcut: presence only; upgrade to `@contentauth/c2pa-web` if verification matters). Metadata is lost on screenshot, WhatsApp/Instagram re-share or most editors, so *absence proves nothing*.

**Layer 2 — SynthID (Google's invisible watermark).**
All images from Gemini / Imagen / Nano Banana carry SynthID in the pixels, so it survives screenshots and metadata stripping. But as of Dec 2026 Google offers no documented developer API for SynthID *image* detection. The check lives only in Google's own consumer surfaces (Gemini app, SynthID Detector portal, Search, Chrome). Open-source SynthID covers text only.
- Builder verifies at build time whether the Gemini API now exposes SynthID verification (official docs only; ignore third-party "SynthID API" blogs). If it does: call it in Smart mode, treat a positive as measured, same weight as Layer 1.
- If it does not: no automated check. Do **not** ask the Gemini model "does this have SynthID" through a normal prompt; without the detector tool it can only guess, and a guess presented as a watermark result is a false claim. The UI shows a "Check for SynthID in the Gemini app" tip when Layer 1 finds nothing and the photo looks AI-made (Layer 3).
- SynthID only detects Google-made images. A negative never means "real".

**Layer 3 — Visual estimate (estimated).**
CLIP "cartoon/AI-looking" (Private) and Gemini `aiGenerated` (Smart, already in §8). Modern generators fool both often, so this only lowers the Authenticity factor; it is never a hard stop.

Rejected: a dedicated in-browser AI-image classifier (e.g. Hugging Face SDXL detectors via Transformers.js). Extra ~100–350 MB, trained on older generators, high false-positive rate on retouched or filtered phone photos. Not worth it for a signal we would still have to mark "estimated".

## 7. Scoring (server/scoring.ts)

### 7.1 Hard stops (checked first)

| Condition | Result |
|---|---|
| `nsfw ≥ 0.9`, or `nsfw ≥ 0.7` with a face (or Gemini unsafe) | Verdict "Not allowed", no score, moderation message. Art without a face scored 0.77 in testing, so face-less images go to the next gate instead. |
| **Profile photo gate:** `faceCount == 0`, or CLIP `illustration ≥ 0.85` | Verdict "Not a profile photo", no score. Message says why (no face / face not clear / drawing or logo) and one fix. |
| `aiDeclared.found` (or SynthID positive, if the API exists) | Score capped at 2, "Don't use", message "This file says it was made by AI. Dating profiles need real photos of you." |
| `faceCount > 1` | Score capped at 4, "Don't use" (group photo) |
| sunglasses or face covered (label prob ≥ 0.6) | Score capped at 5, "Don't use" |
| short side < 400 px | Score capped at 4, "Don't use" |

### 7.2 Weighted factors (each 0–1, total × 10)

| Factor | Weight | Inputs |
|---|---|---|
| Face visibility & clarity | 25% | `faceHeightRatio`, `yaw`/`pitch`, `blurFace` |
| Lighting | 15% | `clipHigh`, `clipLow`, `contrastFace`, `backlitRatio` |
| Sharpness & resolution | 15% | `blurImage`, short side |
| Expression & eye contact | 15% | `smile`, `eyesOpen`, `gazeOff`, `yaw` |
| Framing & composition | 10% | face centre position, headroom, aspect ratio, `subjectFill` |
| Background | 10% | `bgClutter`, CLIP clean/cluttered |
| Authenticity | 10% | CLIP/Gemini filter, screenshot, AI-look (Layer 3 of §6.1), mirror selfie |

Each factor is built from small piecewise-linear "ramp" functions (e.g. `faceHeightRatio` 0.2–0.45 → 1.0, falling to 0 at 0.05). Thresholds are constants at the top of `scoring.ts` so they can be tuned and changed live.

Final score = round to 1 decimal of min(cap, Σ weight × factor × 10).

Verdict bands: ≥ 7.0 "Use it", 5.0–6.9 "Could work", < 5.0 or any hard stop "Don't use".

Weights are initial values. The candidate will justify them from research (see §11) and adjust after testing on a sample set.

### 7.3 Reasons ("why this score")

Deterministic templates, not model text. Each factor emits:
- a strength line when its score ≥ 0.8 ("Face fills a good share of the frame and is sharp")
- a weakness line when its score < 0.6, naming the measured cause ("Strong backlight: your face is much darker than the background")
- a tag `measured` (pixel/MediaPipe) or `estimated` (CLIP/Gemini label)

The headline explains the gap: "6.4/10 — held back mostly by lighting (−1.1) and background (−0.6)."

### 7.4 Improvements ("how to get higher")

For every factor below 0.9: potential gain = weight × (1 − factor) × 10, plus the cap lift if a hard stop is the cause. Fixes are sorted by gain and shown as "+1.1 — Face a window or shoot in shade; avoid light behind you." A projected score is shown: "Fix the top 2 and this photo could reach ~8.1."

Each failing sub-signal maps to one concrete tip (lighting, pose, framing, background, expression, retake).

### 7.5 Fairness rules (in code and in write-up)

- No inputs for age, gender, ethnicity, attractiveness or body. Gemini's schema has no such fields; the prompt forbids appearance judgements.
- Lighting uses clipping and contrast, not absolute face brightness, so darker skin is not marked "underexposed". `backlitRatio` has a wide tolerance and low weight for the same reason.
- A closed-mouth smile scores fully; smile is one input of one 15% factor, and neutral expressions are never a hard stop.
- Face detection only (where the face is), never recognition (who it is).
- "Looks AI-made" is never a hard stop. Retouching, beauty filters and studio lighting trigger visual AI detectors, so only a declared marker (or a real SynthID result) can block a photo.
- The UI states that the score rates the photo, not the person.

## 8. Smart mode (Gemini)

- Only when the user turns Smart mode on. UI shows "Photo will be sent to Google Gemini for extra checks; not stored."
- Client sends a 768 px JPEG (already EXIF-stripped) alongside signals.
- Model: `GEMINI_MODEL` env var, a comma-separated fallback list (next model tried on 503/429/404). Default `gemini-3.5-flash-lite,gemini-3.5-flash` with minimal thinking (yes/no labels need no reasoning). Checked against the key's model list on 2026-12-19: 2.5 Flash is closed to new users, 3.5 Flash thinks past the 12 s timeout.
- Structured output (JSON schema) with booleans + confidence only: `sunglasses`, `faceCovered`, `mirrorSelfie`, `heavyFilter`, `screenshot`, `aiLooking`, `illustration`, `unsafe`, plus `faceCount` (no appearance fields).
- Timeout 12 s. On error/timeout, fall back to the Private result and show "Smart checks unavailable".
- Rate limit (`server/rateLimit.ts`): 20 Smart photos per IP per hour and 300 per day per server instance. Over the limit the photo is scored on-device and the UI says so. In memory only: on Vercel each instance counts separately; move to Upstash/Vercel KV if abuse shows up.

Reconciliation rules (shown in the Signals panel so the reviewer can see the checking):
- Local always wins on face count, blur, lighting, resolution, framing.
- Gemini wins outright when it is sure (confidence ≥ 0.85). Below that, if CLIP and Gemini disagree strongly the label is marked "uncertain" and its penalty is halved; otherwise Gemini replaces CLIP when confidence ≥ 0.6.
- Gemini `unsafe` or local NSFWJS → moderation stop (either one is enough).
- Any discarded Gemini claim is listed: "Model said 2 faces; detector found 1 — kept detector."

## 9. Bonus: 3 photos

- Compare view accepts exactly up to 3 photos.
- Each photo goes through the same pipeline (sequential locally to save memory; one server request with 3 signal sets).
- Ranked by score; ties broken by face visibility factor, then lighting.
- Explanation per rank built from factor differences: "#1 beats #2 mainly on lighting (+1.4) and expression (+0.6)."
- No claim that the photos are the same person; treated as the user's photos as given.

## 10. Frontend

Single page, mobile-first, DatePe's own theme (from datepe.in): Poppins, solid pill buttons in red #D64545 and near-black #232323, orange accent #FF9B2F, white page with a soft pink glow, pink gradient #FF6188→#F2295B for progress fills. No sparkle icons.

Everything happens in one place: the upload box becomes the photo, the scan runs over that same photo, and the right column changes from "what you'll get" to live steps to the result. No screen swaps. Photo column is the wider one; the score card is a compact single row.

```
[ Profile Photo Analyzer ]          ( Private ● | Smart )
┌───────────────────────────────┐
│  Drop a photo or tap to upload │   [ Compare 3 photos ]
└───────────────────────────────┘
Loading: photo preview + steps ticking off
  ✓ Finding your face  ✓ Checking light  … Reading background
Result:
  [photo with face box]   ( 7.2 /10 ring )   USE IT
  Why: ✓ Sharp, well-lit face   ✗ Busy background (estimated)
  Factor bars: Face ▓▓▓▓▓▓▓▓░ Lighting ▓▓▓▓▓▓░░ …
  Improve: +0.8 Plain wall or outdoors behind you  …
  "Fix the top 2 → ~8.4"
  [ Download report ]  [ Show raw signals ]
```

- Scan animation over the photo itself: viewfinder corners, sweeping light band, dot grid, face box locks on when found, step pill + progress bar. Driven by real pipeline steps, each shown for at least 340 ms so the scan reads even when models are cached.
- Privacy badge: "Nothing left your device" (Private) / "Sent to Gemini, not stored" (Smart).
- AI check row: "Made with AI — declared in file (C2PA / Gemini)" (red), "Looks AI-made — estimate" (amber, with Gemini-app SynthID tip), or "No AI markers found — this can't prove a photo is real" (grey).
- **Issues marked on the photo:** main face box (green good / amber needs work), dashed boxes on other people, yellow tint on blown-out or crushed areas, pink tint on busy background. Toggle chips per layer and "Hide marks". Built from a coarse 32 px grid computed in the browser; never sent to the server.
- **Mobile:** score first, then the marked photo, then reasons and fixes. Primary actions sit in a bottom bar in thumb reach (Choose a photo / Try another + Download), with safe-area padding.
- "Show raw signals" panel lists every measured number and every reconciliation decision (for the demo and the call).
- "Download report" = print stylesheet → browser "Save as PDF" (covers the sample-report deliverable without extra libraries).
- Models preload in the background on page open; CLIP runs in a Web Worker so the UI never freezes.

## 11. Research input (owned by the candidate)

The candidate researches what makes dating photos perform (e.g. Photofeeler studies, OkCupid / Hinge / Tinder published guidance and data) and uses it to justify the factors, weights and thresholds in the write-up. The design's weights are a starting point to adjust after that.

## 12. Privacy summary

- Private mode: photo never leaves the browser; server receives numbers only.
- Smart mode: downscaled, EXIF-stripped copy sent to Gemini via our server; held in memory for the request only; never written to disk or logged.
- Models are fetched from CDN (or self-hosted in `public/models`); fetching a model sends no user data.
- No analytics, no cookies, no storage.

## 13. Testing

- `scoring.test.ts`: fixture Signals for each hard stop, each verdict band, fairness cases (dark-skin-style low face luminance with good contrast must not lose lighting points), ranking tie-break.
- `provenance.test.ts`: byte fixtures — XMP with `trainedAlgorithmicMedia`, PNG with SD `parameters` chunk, C2PA from a real camera without the AI source type (must NOT flag), plain JPEG.
- Manual AI set: one Gemini/Nano Banana image, one ChatGPT image (both should flag via Layer 1), and a screenshot of each (should not flag; documents the limit).
- Manual set of ~10 varied photos (good portrait, group, sunglasses, backlit, blurry, mirror selfie, low-res, cluttered) to tune thresholds and record before/after.
- Frontend smoke check in browser: upload, both modes, compare view, error states (no face, huge file, non-image, Gemini down).

## 14. Left to the builder

- Exact ramp thresholds after testing on sample photos.
- Exact CLIP label wording (prompt phrasing affects accuracy).
- Exact Gemini model id on the free tier at build time.
- Whether Google has shipped a developer SynthID image-detection API (official docs only); wire it into Smart mode if yes.
- Whether to self-host model files or use CDN.
- Visual styling details within the DatePe-like direction above.

## 15. Builder's calls (settled during review, change freely)

- Tuned on 12 real photos (2026-12-19): CLIP's "cluttered background" label is dropped (it called plain studio walls cluttered; measured edge density is used instead). Sunglasses stop needs ≥ 0.7 (clear glasses scored ~0.55). "AI-looking" and "heavy filter" penalties start at 0.65 / 0.8. A neutral face keeps 60% of the smile input and is never listed as a weakness. A strength line is shown only when none of its inputs is weak.
- Known limits from testing: CLIP did not flag an AI-generated photo (16%); blurred or turned background faces are not always detected.

- Accepted files: JPEG, PNG, WebP up to 15 MB. HEIC is rejected with a "convert to JPEG" message (most browsers can't decode it).
- Dev setup: Vite on 5173 proxies `/api` to Express on 3001; one `npm run dev` starts both (via `concurrently`).
- Gemini key in `server/.env` (`GEMINI_API_KEY`), never sent to the client; `.env` git-ignored. Without a key, Smart mode toggle is disabled with a tooltip.
- Express body limit 2 MB per request (3 × 768 px JPEGs fit).
