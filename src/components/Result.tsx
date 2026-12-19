import {
  ArrowCounterClockwise, ArrowRight, Check, CircleNotch, DownloadSimple, Lightning, LockSimple, Prohibit, Robot, Brain, UserCircleDashed, Warning, X,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { Mode, Report, Verdict } from '../../shared/types';
import { clipState, STEPS } from '../analysis';
import ScoreRing from './ScoreRing';
import SignalsPanel from './SignalsPanel';

export const VERDICT_TEXT: Record<Verdict, string> = { use: 'Use it', maybe: 'Could work', dont: 'Don’t use', blocked: 'Not allowed', notprofile: 'Not a profile photo' };
const VERDICT_STYLE: Record<Verdict, string> = {
  use: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  maybe: 'bg-amber-50 text-amber-800 ring-amber-200',
  dont: 'bg-rose-50 text-rose-700 ring-rose-200',
  blocked: 'bg-slate-100 text-slate-700 ring-slate-200',
  notprofile: 'bg-violet-50 text-violet-800 ring-violet-200',
};
const VERDICT_ICON = { use: Check, maybe: Warning, dont: X, blocked: Prohibit, notprofile: UserCircleDashed };

const rise = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 260, damping: 26 } } };
const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.1 } } };

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function VerdictChip({ verdict, big = false }: { verdict: Verdict; big?: boolean }) {
  const Icon = VERDICT_ICON[verdict];
  return (
    <motion.span
      initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 18, delay: 0.9 }}
      className={`inline-flex items-center gap-1.5 rounded-full font-extrabold uppercase tracking-wide ring-1 ${VERDICT_STYLE[verdict]} ${big ? 'px-3.5 py-1.5 text-xs sm:text-sm' : 'px-2.5 py-1 text-xs'}`}
    >
      <Icon weight="bold" className={big ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden />
      {VERDICT_TEXT[verdict]}
    </motion.span>
  );
}

/** The one page layout: photo on the left (sticky on desktop), insights on the right. Stacks on phones. */
export function Workspace({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8">
      <div className="space-y-4 lg:sticky lg:top-24">{left}</div>
      <div className="min-w-0">{right}</div>
    </div>
  );
}

// ---------- Right column states ----------

/** Before upload: what you will get, drawn as a quiet preview. */
export function EmptyPanel() {
  const bars = [['Face visibility', 0.9], ['Lighting', 0.7], ['Sharpness', 0.85], ['Expression', 0.6], ['Background', 0.45]] as const;
  return (
    <div className="card relative overflow-hidden p-6">
      <div className="relative flex items-center gap-5">
        <div className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-[6px] border-rose-100 text-2xl font-semibold text-rose-300">?</div>
        <div>
          <h2 className="text-xl">Your results appear here</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">A score out of 10, a clear verdict, what’s working, and the fixes worth the most points.</p>
        </div>
      </div>
      <ul className="relative mt-7 space-y-3.5" aria-hidden>
        {bars.map(([label, v]) => (
          <li key={label}>
            <div className="text-xs font-bold text-muted">{label}</div>
            <div className="mt-1.5 h-2 rounded-full bg-rose-50"><div className="h-full rounded-full bg-rose-100" style={{ width: `${v * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const subscribe = (cb: () => void) => { clipState.listeners.add(cb); return () => { clipState.listeners.delete(cb); }; };

/** While scanning: live step list and skeletons where the results will land. */
export function ProgressPanel({ step, label }: { step: number; label: string }) {
  const clipProgress = useSyncExternalStore(subscribe, () => (clipState.ready || clipState.failed ? 100 : clipState.progress));
  return (
    <div className="space-y-5" aria-live="polite">
      <div className="card p-6 sm:p-8">
        <h2 className="text-xl">{label}</h2>
        <p className="mt-1 text-sm text-muted">{clipProgress < 100 ? 'Runs on your device. The first scan also downloads the checkers, so it can take about half a minute.' : 'Runs on your device. Usually a few seconds.'}</p>
        <ol className="mt-5 space-y-3">
          {STEPS.map((s, i) => {
            const done = i < step, active = i === step;
            return (
              <li key={s} className={`flex items-center gap-3 text-[15px] transition-colors duration-300 ${done ? 'text-ink' : active ? 'font-bold text-ink' : 'text-muted/60'}`}>
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors duration-300 ${done ? 'bg-good text-white' : active ? 'bg-rose-100 text-primary' : 'bg-slate-100'}`}>
                  {done ? (
                    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }}><Check weight="bold" className="h-3.5 w-3.5" aria-hidden /></motion.span>
                  ) : active ? <CircleNotch weight="bold" className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                </span>
                {s}
                <span className="sr-only">{done ? '(done)' : active ? '(in progress)' : ''}</span>
              </li>
            );
          })}
        </ol>
        {clipProgress < 100 && (
          <div className="mt-5 rounded-2xl bg-rose-50 p-3">
            <div className="flex justify-between text-xs font-semibold"><span>Downloading vision model (first visit only)</span><span className="tabular-nums">{clipProgress}%</span></div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-rose-100">
              <motion.div className="h-full origin-left rounded-full bg-brand" animate={{ scaleX: clipProgress / 100 }} />
            </div>
          </div>
        )}
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="card space-y-3 p-6" aria-hidden>
          <div className="shimmer h-4 w-1/3 rounded-full" />
          <div className="shimmer h-3 w-full rounded-full" />
          <div className="shimmer h-3 w-5/6 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** Done: score, reasons, breakdown, fixes. `reveal` scrolls to it on stacked layouts, where the photo fills the screen. */
export function ResultPanel({ report, mode, onReset, reveal = false }: { report: Report; mode: Mode; onReset?: () => void; reveal?: boolean }) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (reveal && window.innerWidth < 1024) top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [reveal]);
  return (
    <motion.div ref={top} initial="hidden" animate="show" variants={stagger} className="scroll-mt-24 space-y-5">
      {/* Compact score card: ring + verdict + one line */}
      <motion.section variants={rise} className="card flex items-center gap-4 p-4 sm:p-5" aria-labelledby="score-heading">
        <div className="shrink-0"><ScoreRing score={report.score} verdict={report.verdict} size={88} /></div>
        <div className="min-w-0">
          <VerdictChip verdict={report.verdict} />
          <h2 id="score-heading" className="mt-2 text-base leading-snug sm:text-lg">{cap(report.headline.replace(/^\d+(\.\d)?\/10 — /, ''))}</h2>
        </div>
      </motion.section>
      <motion.div variants={rise}><AiRow report={report} /></motion.div>

      {report.reasons.length > 0 && (
        <motion.section variants={rise} className="card p-5 sm:p-7" aria-labelledby="why-heading">
          <h3 id="why-heading" className="text-lg">{report.score === null ? 'What we found' : 'Why this score'}</h3>
          <motion.ul variants={stagger} className="mt-4 space-y-2.5">
            {report.reasons.map((r) => (
              <motion.li variants={rise} key={r.text} className="flex items-start gap-3">
                <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${r.good ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                  {r.good ? <Check weight="bold" className="h-3.5 w-3.5" aria-label="Strength" /> : <X weight="bold" className="h-3.5 w-3.5" aria-label="Weakness" />}
                </span>
                <span className="flex-1 text-[15px] leading-relaxed">
                  {r.text}
                  {r.kind === 'estimated' && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 align-middle text-[11px] font-bold uppercase tracking-wide text-slate-600">estimated</span>}
                </span>
              </motion.li>
            ))}
          </motion.ul>
        </motion.section>
      )}

      {report.fixes.length > 0 && (
        <motion.section variants={rise} className="card p-5 sm:p-7" aria-labelledby="fix-heading">
          <h3 id="fix-heading" className="flex items-center gap-2 text-lg"><Lightning weight="fill" className="h-5 w-5 text-accent" aria-hidden />{report.score === null ? 'What to do' : 'How to score higher'}</h3>
          <motion.ol variants={stagger} className="mt-4 space-y-2.5">
            {report.fixes.map((f) => (
              <motion.li variants={rise} key={f.text} className="flex items-center gap-3 rounded-2xl border border-line/70 bg-rose-50/40 p-3">
                <span className="grid min-w-12 shrink-0 place-items-center rounded-full bg-primary px-2.5 py-1 text-sm font-extrabold tabular-nums text-white">
                  {f.gain > 0 ? `+${f.gain.toFixed(1)}` : <ArrowRight weight="bold" className="h-4 w-4" aria-label="Do this" />}
                </span>
                <span className="text-[15px]">{f.text}</span>
              </motion.li>
            ))}
          </motion.ol>
          {report.projected !== null && (
            <p className="mt-4 rounded-2xl bg-gradient-to-r from-rose-100 to-orange-100 px-4 py-3 text-[15px] font-semibold text-ink">
              Fix the top {Math.min(2, report.fixes.length)} and this photo could reach <span className="font-display text-xl text-primary">~{report.projected.toFixed(1)}</span>
            </p>
          )}
        </motion.section>
      )}

      {report.factors.length > 0 && (
        <motion.section variants={rise} className="card p-5 sm:p-7" aria-labelledby="factors-heading">
          <h3 id="factors-heading" className="text-lg">Breakdown</h3>
          <ul className="mt-5 space-y-4">
            {report.factors.map((f, i) => {
              const color = f.score >= 0.8 ? 'from-emerald-400 to-emerald-500' : f.score >= 0.6 ? 'from-amber-300 to-amber-500' : 'from-rose-400 to-primary';
              return (
                <li key={f.key}>
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="font-bold text-ink">{f.label} <span className="font-semibold text-muted">· {Math.round(f.weight * 100)}%</span></span>
                    <span className="tabular-nums font-semibold">{(f.score * f.weight * 10).toFixed(1)} <span className="text-muted">/ {(f.weight * 10).toFixed(1)}</span></span>
                  </div>
                  <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-rose-50" role="meter" aria-label={f.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f.score * 100)}>
                    <motion.div className={`h-full origin-left rounded-full bg-gradient-to-r ${color}`} initial={{ scaleX: 0 }} animate={{ scaleX: f.score }} transition={{ duration: 0.9, delay: 0.3 + i * 0.06, ease: [0.22, 1, 0.36, 1] }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </motion.section>
      )}

      <motion.div variants={rise} className="no-print hidden flex-wrap gap-3 sm:flex">
        {onReset && (
          <button onClick={onReset} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 font-semibold text-white shadow-lift transition-colors duration-200 hover:bg-primary-dark active:scale-[0.98]">
            <ArrowCounterClockwise weight="bold" className="h-4 w-4" aria-hidden />Try another photo
          </button>
        )}
        <button onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-white px-5 font-bold text-ink transition-colors duration-200 hover:border-primary hover:text-primary">
          <DownloadSimple weight="bold" className="h-4 w-4" aria-hidden />Download report
        </button>
      </motion.div>
      <motion.div variants={rise}><SignalsPanel report={report} /></motion.div>
      <motion.div variants={rise}><PrivacyNote mode={mode} report={report} /></motion.div>
    </motion.div>
  );
}

/** Crossfades between the three right-column states without moving the page. */
export function Panel({ k, children }: { k: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={k} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }} transition={{ duration: 0.3 }}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

// ---------- Under the photo ----------

export function AiRow({ report }: { report: Report }) {
  const { status, detail } = report.ai;
  const style = { declared: 'border-rose-200 bg-rose-50 text-rose-800', likely: 'border-amber-200 bg-amber-50 text-amber-900', none: 'border-slate-200 bg-white text-slate-600' }[status];
  const title = { declared: 'Made with AI', likely: 'Looks AI-made', none: 'No AI markers' }[status];
  return (
    <div className={`flex gap-3 rounded-2xl border px-4 py-3 ${style}`}>
      <Robot weight="duotone" className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="text-sm">
        <span className="font-semibold">AI check · {title}. </span>
        <span className="leading-relaxed opacity-90">{detail}</span>
      </div>
    </div>
  );
}

export function PrivacyNote({ mode, report }: { mode: Mode; report?: Report }) {
  // After a result, describe what actually happened to the photo, not the current toggle.
  const how = report ? report.smart : mode === 'private' ? 'off' : 'smart';
  const priv = how === 'off';
  if (how === 'smart') return null; // already shown in the strip under the header
  const text = {
    off: report ? 'Nothing left your device. Only numbers were scored.' : 'Private mode: your photo never leaves this device.',
    smart: 'A small copy goes to Google Gemini for extra checks, not stored.',
    on: 'Checked with Google Gemini too. Not stored.',
    unavailable: 'Gemini didn’t answer in time, so this is the on-device result.',
    limited: 'Smart mode limit reached for now, so this is the on-device result. Nothing went to Gemini.',
  }[how];
  return (
    <p className="flex items-center justify-center gap-2 text-center text-xs font-medium text-muted">
      {priv ? <LockSimple weight="bold" className="h-3.5 w-3.5 shrink-0 text-good" aria-hidden /> : <Brain weight="bold" className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />}
      {text}
    </p>
  );
}

/** Thumb-reach actions on phones, pinned to the bottom of the screen. */
export function MobileBar({ children }: { children: ReactNode }) {
  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line/60 bg-white/85 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl sm:hidden">
      <div className="flex gap-3">{children}</div>
    </div>
  );
}
export const barPrimary = 'inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary font-semibold text-white shadow-lift active:scale-[0.98] disabled:opacity-45';
export const barIcon = 'grid h-12 w-12 place-items-center rounded-full border border-line bg-white text-ink active:scale-[0.96]';
