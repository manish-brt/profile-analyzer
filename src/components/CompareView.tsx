import { Crown, Plus, Scales, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { AnalyzeResponse, Mode } from '../../shared/types';
import type { Item, Status } from '../App';
import PhotoStage from './PhotoStage';
import { barIcon, barPrimary, MobileBar, ResultPanel, VERDICT_TEXT, Workspace } from './Result';
import ScoreRing from './ScoreRing';
import Uploader from './Uploader';

/** Compare up to 3 photos on the same page: tray of photos → each scans in place → ranked, with details below. */
export default function CompareView({ items, status, ranking, mode, onAdd, onRemove, onRun, onReset }: {
  items: Item[]; status: Status; ranking: AnalyzeResponse['ranking']; mode: Mode;
  onAdd: (files: File[]) => unknown; onRemove: (id: number) => void; onRun: () => void; onReset: () => void;
}) {
  const order = ranking?.order ?? items.map((_, i) => i);
  const [selected, setSelected] = useState(0);
  useEffect(() => { if (status === 'done') setSelected(order[0] ?? 0); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = items.findIndex((it) => !it.analysis); // the one scanning now
  const chosen = items[selected];
  const detail = useRef<HTMLDivElement>(null);
  // The full report sits below the ranking: bring it into view when a photo is picked.
  const pick = (i: number) => { setSelected(i); requestAnimationFrame(() => detail.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
  const hint = ['Add 2 or 3 of your photos.', 'Add at least one more photo.', 'Add a third photo, or rank these two.', 'Ready. We rate each one and rank them.'][items.length];

  return (
    <div className="space-y-6">
      <div className="card p-3 sm:p-5">
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <AnimatePresence mode="popLayout">
            {items.map((it, i) => {
              const rank = order.indexOf(i);
              const r = it.report;
              return (
                <motion.div key={it.id} layout initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }} className="relative">
                  {status === 'scanning' && i === active ? (
                    <PhotoStage compact src={it.src} step={it.step} faceBox={it.faceBox} />
                  ) : (
                    <button
                      onClick={() => r && pick(i)} disabled={!r} aria-pressed={r ? selected === i : undefined}
                      className={`relative block aspect-[4/5] w-full overflow-hidden rounded-[20px] bg-rose-100 text-left transition-shadow duration-200 ${r && selected === i ? 'ring-[3px] ring-primary ring-offset-2' : ''} ${r ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      <img src={it.src} alt={`Photo ${i + 1}`} className={`h-full w-full object-cover transition duration-500 ${status === 'scanning' && !it.analysis ? 'opacity-50 grayscale' : ''}`} />
                      {status === 'scanning' && (
                        <span className="absolute inset-x-0 bottom-2 mx-auto w-fit rounded-full bg-ink/70 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur">{it.analysis ? 'Scanned' : 'Waiting'}</span>
                      )}
                      {r && (
                        <>
                          <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-ink/85 via-ink/40 to-transparent" />
                          <span className={`absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold shadow ${rank === 0 ? 'bg-gradient-to-r from-amber-300 to-orange-400 text-ink' : 'bg-white/90 text-ink'}`}>
                            {rank === 0 && <Crown weight="fill" className="h-3.5 w-3.5" aria-hidden />}#{rank + 1}
                          </span>
                          <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 p-2 sm:flex-row sm:gap-3 sm:p-3">
                            <div className="rounded-full bg-white/95 p-0.5"><ScoreRing score={r.score} verdict={r.verdict} size={52} /></div>
                            <span className="text-center text-[11px] font-extrabold uppercase leading-tight tracking-wide text-white sm:text-left sm:text-xs">{VERDICT_TEXT[r.verdict]}</span>
                          </div>
                        </>
                      )}
                    </button>
                  )}
                  {status === 'idle' && (
                    <button onClick={() => onRemove(it.id)} aria-label={`Remove photo ${i + 1}`} className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-ink shadow transition-transform hover:scale-110">
                      <X weight="bold" className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </motion.div>
              );
            })}
            {status === 'idle' && items.length < 3 && (
              <motion.div key="add" layout className="aspect-[4/5]">
                <Uploader compact id="compare-upload" max={3 - items.length} label={`Add photo ${items.length + 1}`} onFiles={onAdd} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        {status === 'idle' && (
          <div className="mt-4 flex items-center justify-between gap-3 px-1">
            <p className="text-sm text-muted">{hint}</p>
            <button disabled={items.length < 2} onClick={onRun} className="hidden min-h-12 items-center gap-2 rounded-full bg-primary px-6 font-bold text-white shadow-lift transition-all duration-200 hover:bg-primary-dark active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:inline-flex">
              <Scales weight="bold" className="h-5 w-5" aria-hidden />Rank my photos
            </button>
          </div>
        )}
        {status === 'scanning' && <p className="mt-4 px-1 text-sm font-semibold text-ink">Scanning photo {active + 1} of {items.length}…</p>}
      </div>

      {status === 'done' && ranking && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card p-5 sm:p-6">
          <h2 className="text-lg">Why this order</h2>
          <ul className="mt-3 space-y-2">
            {ranking.explanations.map((e) => <li key={e} className="flex gap-2 text-[15px]"><span className="text-primary" aria-hidden>•</span>{e}</li>)}
          </ul>
          <p className="mt-3 text-xs text-muted">Tap a photo to see its full report below.</p>
        </motion.div>
      )}

      <div ref={detail} className="scroll-mt-24">
      {status === 'done' && chosen?.report && (
        <AnimatePresence mode="wait">
          <motion.div key={chosen.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            <Workspace
              left={<PhotoStage src={chosen.src} step={5} report={chosen.report} overlay={chosen.analysis?.overlay} />}
              right={<ResultPanel report={chosen.report} mode={mode} onReset={onReset} />}
            />
          </motion.div>
        </AnimatePresence>
      )}
      </div>

      {status === 'idle' && (
        <MobileBar>
          {items.length < 2
            ? <label htmlFor="compare-upload" className={barPrimary}>Add photos ({items.length}/3)</label>
            : (
              <>
                {items.length < 3 && <label htmlFor="compare-upload" aria-label="Add a third photo" className={barIcon}><Plus weight="bold" className="h-5 w-5" aria-hidden /></label>}
                <button onClick={onRun} className={barPrimary}><Scales weight="bold" className="h-5 w-5" aria-hidden />Rank {items.length} photos</button>
              </>
            )}
        </MobileBar>
      )}
    </div>
  );
}
