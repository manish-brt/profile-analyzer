import { Eye, EyeSlash, ScanSmiley } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Box, Report } from '../../shared/types';
import type { Analysis } from '../analysis';
import { STEPS } from '../analysis';

type Layer = 'face' | 'people' | 'light' | 'busy';

/**
 * The uploaded photo, kept in one place for the whole flow:
 * while scanning it shows a viewfinder sweep and locks onto the face; when done it shows the issue marks.
 */
export default function PhotoStage({ src, step, faceBox, report, overlay, compact = false }: {
  src: string;
  step: number; // pipeline step while scanning
  faceBox?: Box | null; // known once the face step is done
  report?: Report; // present when done
  overlay?: Analysis['overlay'];
  compact?: boolean; // small tiles in compare mode
}) {
  const scanning = !report;
  const marks = useMarks();
  const view = useMemo(() => (report && overlay ? layersFor(report, overlay) : null), [report, overlay]);
  return (
    <div className={compact ? 'overflow-hidden' : 'card overflow-hidden'}>
      <div className={`relative overflow-hidden bg-neutral-900 ${compact ? 'rounded-[18px]' : 'rounded-[24px]'}`}>
        {/* blurred copy fills the letterbox, like a dating-app photo card */}
        <img src={src} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl" />
        {/* compact tiles keep the 4:5 card shape of their neighbours; the main stage shows the whole photo */}
        <div className={compact ? 'relative aspect-[4/5]' : 'relative mx-auto w-fit'}>
          <motion.img
            src={src} alt={scanning ? 'Your photo being scanned' : 'Your photo with issues marked'}
            className={compact ? 'block h-full w-full object-cover' : 'block max-h-[56vh] min-h-64 w-auto max-w-full object-contain lg:max-h-[calc(100dvh-11rem)] lg:min-h-72'}
            animate={{ filter: scanning ? 'saturate(0.85) brightness(0.9)' : 'saturate(1) brightness(1)' }}
            transition={{ duration: 0.6 }}
          />
          <AnimatePresence>{scanning && <ScanOverlay key="scan" step={step} faceBox={compact ? null : faceBox} compact={compact} />}</AnimatePresence>
          {report && overlay && view && <IssueMarks report={report} overlay={overlay} view={view} compact={compact} marks={marks} />}
        </div>
      </div>
      {view && !compact && <div className="px-3 pb-2"><Legend layers={view.layers} marks={marks} /></div>}
    </div>
  );
}

// ---------- Scanning ----------

function ScanOverlay({ step, faceBox, compact }: { step: number; faceBox?: Box | null; compact: boolean }) {
  return (
    <motion.div className="pointer-events-none absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }} aria-hidden>
      {/* dot grid */}
      <div className="absolute inset-0 opacity-30 [background-image:radial-gradient(rgb(255_255_255/0.7)_1px,transparent_1.2px)] [background-size:14px_14px]" />
      {/* sweeping band + glowing line */}
      <div className="absolute inset-x-0 top-0 h-1/3 animate-sweep">
        <div className="h-full w-full bg-gradient-to-b from-transparent via-rose-400/25 to-rose-400/50" />
        <div className="h-[2px] w-full bg-white shadow-[0_0_16px_4px_rgb(251_113_133/0.95)]" />
      </div>
      {/* viewfinder corners */}
      {['left-3 top-3 border-l-[3px] border-t-[3px] rounded-tl-xl', 'right-3 top-3 border-r-[3px] border-t-[3px] rounded-tr-xl', 'bottom-3 left-3 border-b-[3px] border-l-[3px] rounded-bl-xl', 'bottom-3 right-3 border-b-[3px] border-r-[3px] rounded-br-xl'].map((c) => (
        <span key={c} className={`absolute ${compact ? 'h-5 w-5' : 'h-9 w-9'} animate-pulse border-white/90 ${c}`} />
      ))}
      {/* face lock-on */}
      <AnimatePresence>
        {faceBox && (
          <motion.div
            className="absolute"
            style={{ left: `${faceBox.x * 100}%`, top: `${faceBox.y * 100}%`, width: `${faceBox.w * 100}%`, height: `${faceBox.h * 100}%` }}
            initial={{ opacity: 0, scale: 1.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }}
          >
            <div className="absolute inset-0 rounded-2xl border-2 border-emerald-300 shadow-[0_0_24px_rgb(52_211_153/0.7)]" />
            <div className="absolute -inset-2 animate-ping rounded-3xl border border-emerald-300/60 [animation-duration:1.6s]" />
            {!compact && (
              <span className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-emerald-400 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-emerald-950 shadow">
                Face found
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {/* status pill + progress */}
      <div className={`absolute inset-x-0 top-0 flex flex-col-reverse ${compact ? 'p-2' : 'px-14 pt-4'}`}>
        <div className="mx-auto mt-2 flex w-fit items-center gap-2 rounded-full bg-ink/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md">
          <ScanSmiley weight="bold" className="h-4 w-4 animate-pulse text-rose-300" />
          <AnimatePresence mode="wait">
            <motion.span key={step} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              {compact ? `${Math.round((step / (STEPS.length - 1)) * 100)}%` : `${STEPS[step]}…`}
            </motion.span>
          </AnimatePresence>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/20">
          <motion.div className="h-full origin-left rounded-full bg-brand" animate={{ scaleX: (step + 1) / STEPS.length }} transition={{ ease: [0.22, 1, 0.36, 1], duration: 0.5 }} />
        </div>
      </div>
    </motion.div>
  );
}

// ---------- Issue marks (done) ----------

/** Which mark layers this photo has; worked out once per photo. */
function layersFor(report: Report, overlay: Analysis['overlay']) {
  const s = report.signals;
  const faceOk = (report.factors.find((f) => f.key === 'face')?.score ?? 0) >= 0.8;
  return {
    faceOk,
    layers: [
      { id: 'face' as const, label: faceOk ? 'Your face' : 'Face needs work', swatch: faceOk ? 'bg-emerald-500' : 'bg-amber-500', show: !!s.faceBox },
      { id: 'people' as const, label: s.faceCount > 1 ? 'Other people' : 'People behind you', swatch: 'bg-rose-500', show: overlay.otherBoxes.length > 0 },
      { id: 'light' as const, label: 'Blown-out / too dark', swatch: 'bg-yellow-400', show: s.clipHigh + s.clipLow > 0.02 && overlay.grid.clipped.some(Boolean) },
      { id: 'busy' as const, label: 'Busy background', swatch: 'bg-fuchsia-500', show: s.bgClutter > 0.1 && overlay.grid.busy.some(Boolean) },
    ].filter((l) => l.show),
  };
}

/** On/off state of the marks for one photo; shared by the marks and the legend chips. */
function useMarks() {
  const [all, setAll] = useState(true);
  const [hidden, setHidden] = useState<Set<Layer>>(new Set());
  return {
    all,
    on: (id: Layer) => all && !hidden.has(id),
    toggleAll: () => setAll((a) => !a),
    toggle: (id: Layer) => setHidden((h) => { const n = new Set(h); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
  };
}
type Marks = ReturnType<typeof useMarks>;

type View = ReturnType<typeof layersFor>;

function IssueMarks({ report, overlay, view, compact, marks }: { report: Report; overlay: Analysis['overlay']; view: View; compact: boolean; marks: Marks }) {
  const { faceOk, layers } = view;
  const { on, all, toggleAll } = marks;
  const has = (id: Layer) => layers.some((l) => l.id === id);
  const s = report.signals;
  const canvas = useRef<HTMLCanvasElement>(null);

  const showLight = on('light') && has('light');
  const showBusy = on('busy') && has('busy');
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const { cols, rows, clipped, busy } = overlay.grid;
    c.width = cols; c.height = rows;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, cols, rows);
    for (let i = 0; i < cols * rows; i++) {
      const light = showLight && clipped[i];
      const clutter = showBusy && busy[i];
      if (!light && !clutter) continue;
      ctx.fillStyle = light ? 'rgba(250,204,21,0.5)' : 'rgba(217,70,239,0.28)';
      ctx.fillRect(i % cols, Math.floor(i / cols), 1, 1);
    }
  }, [overlay, showLight, showBusy]); // redraw only when what is shown changes

  const box = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  return (
    <>
      <motion.canvas ref={canvas} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3, duration: 0.6 }} className="pointer-events-none absolute inset-0 h-full w-full blur-[6px]" aria-hidden />
      {s.faceBox && on('face') && (
        <motion.div
          initial={{ opacity: 0, scale: 1.12 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.2, duration: 0.45 }}
          className={`pointer-events-none absolute rounded-2xl border-[3px] ${faceOk ? 'border-emerald-400 shadow-[0_0_20px_rgb(16_185_129/0.55)]' : 'border-amber-400 shadow-[0_0_20px_rgb(245_158_11/0.6)]'}`}
          style={box(s.faceBox)} aria-hidden
        />
      )}
      {on('people') && overlay.otherBoxes.map((b, i) => (
        <motion.div key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 + i * 0.08 }} className="pointer-events-none absolute rounded-xl border-2 border-dashed border-rose-500 bg-rose-500/15" style={box(b)} aria-hidden />
      ))}
      {layers.length > 0 && !compact && (
        <button onClick={toggleAll} aria-pressed={all} className="no-print absolute right-2 top-2 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white/90 px-3 text-xs font-bold text-ink shadow backdrop-blur transition-colors hover:bg-white">
          {all ? <EyeSlash weight="bold" className="h-4 w-4" aria-hidden /> : <Eye weight="bold" className="h-4 w-4" aria-hidden />}
          {all ? 'Hide marks' : 'Show marks'}
        </button>
      )}
    </>
  );
}

function Legend({ layers, marks }: { layers: View['layers']; marks: Marks }) {
  const { on, all, toggle } = marks;
  if (!layers.length) return null;
  return (
    <ul className="flex flex-wrap gap-2 px-1 pb-1 pt-3" aria-label="Marks on the photo">
      {layers.map((l) => (
        <li key={l.id}>
          <button
            onClick={() => toggle(l.id)} aria-pressed={on(l.id)} disabled={!all}
            className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-xs font-bold transition-all duration-200 ${on(l.id) ? 'border-line bg-white text-ink' : 'border-transparent bg-slate-100 text-slate-500 opacity-70'}`}
          >
            <span className={`h-2.5 w-2.5 rounded-full ${l.swatch}`} aria-hidden />{l.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
