import { ArrowCounterClockwise, DownloadSimple, Images, LockSimple, Scales, TrendUp, UploadSimple, UserFocus, WarningCircle, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { AnalyzeRequest, AnalyzeResponse, Box, Mode, Report } from '../shared/types';
import { analyzePhoto, checkFile, preloadModels, STEPS, type Analysis } from './analysis';
import CompareView from './components/CompareView';
import Header from './components/Header';
import PhotoStage from './components/PhotoStage';
import { barIcon, barPrimary, EmptyPanel, MobileBar, Panel, PrivacyNote, ProgressPanel, ResultPanel, Workspace } from './components/Result';
import Uploader from './components/Uploader';

type View = 'single' | 'compare';
export type Status = 'idle' | 'scanning' | 'done';
/** One uploaded photo and everything learned about it so far. */
export interface Item {
  id: number;
  file: File;
  src: string; // object URL of the original file; shown the whole time so nothing jumps
  step: number;
  faceBox?: Box | null;
  analysis?: Analysis;
  report?: Report;
}

let nextId = 0;
const STEP_MS = 340; // minimum time each scan step is shown
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function App() {
  const [mode, setMode] = useState<Mode>('private');
  const [view, setView] = useState<View>('single');
  const [status, setStatus] = useState<Status>('idle');
  const [items, setItems] = useState<Item[]>([]);
  const [ranking, setRanking] = useState<AnalyzeResponse['ranking']>();
  const [error, setError] = useState<string | null>(null);
  const [smartAvailable, setSmartAvailable] = useState(false);
  const work = useRef<HTMLDivElement>(null);

  useEffect(() => {
    preloadModels();
    fetch('/api/config').then((r) => r.json()).then((c) => setSmartAvailable(c.smartAvailable)).catch(() => {});
  }, []);

  const patch = (id: number, p: Partial<Item>) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it)));

  /** Validate and add files. Returns the new items, or null if none could be used. */
  function add(files: File[], max: number): Item[] | null {
    setError(null);
    const room = Math.max(0, max - items.length);
    const kept = files.slice(0, room); // only check the files we will actually use
    const bad = kept.map(checkFile).find(Boolean);
    const good = kept.filter((f) => !checkFile(f)); // one bad file must not cost the good ones
    if (bad) setError(good.length ? `One photo was left out. ${bad}` : bad);
    else if (files.length > room) setError(max === 1 ? 'One photo at a time: the first one was used.' : `Compare takes up to ${max} photos; extra ones were left out.`);
    if (!good.length) return null;
    const fresh = good.map((file) => ({ id: nextId++, file, src: URL.createObjectURL(file), step: 0 }));
    setItems((list) => [...list, ...fresh]);
    return fresh;
  }

  async function run(list: Item[]) {
    setStatus('scanning');
    setRanking(undefined);
    // On phones, bring the photo into view; on desktop it is already on screen.
    if (window.innerWidth < 1024) requestAnimationFrame(() => work.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    let current: Item | undefined; // the photo being scanned, if a failure happens
    try {
      const photos: AnalyzeRequest['photos'] = [];
      for (const it of list) { // one at a time to save memory on phones
        current = it;
        // The pipeline can finish in under a second; show each step for a beat so the scan reads clearly.
        let real = 0;
        let face: Box | null | undefined;
        const paced = (async () => {
          for (let st = 0; st < STEPS.length; st++) {
            while (real < st) await sleep(40);
            patch(it.id, st >= 2 && face !== undefined ? { step: st, faceBox: face } : { step: st });
            await sleep(STEP_MS);
          }
        })();
        let analysis: Analysis;
        try {
          analysis = await analyzePhoto(it.file, mode, (step, faceBox) => { real = step; if (faceBox !== undefined) face = faceBox; });
        } finally {
          real = STEPS.length; // always let the pacing loop finish, even when the photo fails
        }
        await paced;
        patch(it.id, { analysis });
        photos.push({ signals: analysis.signals, image: analysis.smartImage });
      }
      current = undefined; // past the photos: a failure now is not one photo's fault
      const res = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, photos }) });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'The scoring server did not answer. Is it running?');
      const data: AnalyzeResponse = await res.json();
      setItems((cur) => cur.map((it) => { const i = list.findIndex((x) => x.id === it.id); return i >= 0 ? { ...it, report: data.reports[i] } : it; }));
      setRanking(data.ranking);
      setStatus('done');
    } catch (e) {
      const msg = (e as Error).message || 'Something went wrong. Please try another photo.';
      if (list.length > 1 && current) {
        // Compare: drop only the photo that failed and keep the others ready to rank again.
        const failed = current;
        const n = list.indexOf(failed) + 1;
        setError(`Photo ${n} couldn’t be checked: ${msg}`);
        URL.revokeObjectURL(failed.src);
        setItems((cur) => cur.filter((x) => x.id !== failed.id).map(({ id, file, src }) => ({ id, file, src, step: 0 })));
        setStatus('idle');
      } else {
        setError(msg);
        reset();
      }
    }
  }

  function reset() {
    // Read the latest list, not this render's copy: run() may call reset with a stale closure.
    setItems((cur) => { cur.forEach((it) => URL.revokeObjectURL(it.src)); return []; });
    setRanking(undefined);
    setStatus('idle');
  }

  const remove = (id: number) => setItems((list) => {
    const it = list.find((x) => x.id === id);
    if (it) URL.revokeObjectURL(it.src);
    return list.filter((x) => x.id !== id);
  });

  const switchView = (v: View) => { if (status !== 'scanning') { reset(); setView(v); } };
  const single = items[0];

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <Backdrop />
      <Header mode={mode} setMode={setMode} smartAvailable={smartAvailable} locked={status === 'scanning'} />

      <main className="relative mx-auto max-w-6xl px-4 pb-32 pt-8 sm:px-6 sm:pb-20 sm:pt-12">
        <Hero view={view} setView={switchView} locked={status === 'scanning'} />

        <AnimatePresence>
          {error && (
            <motion.div role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mx-auto max-w-2xl overflow-hidden">
              <div className="mt-6 flex items-start gap-3 rounded-2xl border border-rose-200 bg-white p-4 text-rose-800 shadow-card">
                <WarningCircle weight="fill" className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <p className="flex-1 text-[15px] font-semibold">{error}</p>
                <button onClick={() => setError(null)} aria-label="Dismiss" className="grid h-8 w-8 place-items-center rounded-full hover:bg-rose-50"><X weight="bold" className="h-4 w-4" aria-hidden /></button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div ref={work} className="mt-8 scroll-mt-24 sm:mt-10">
          {view === 'single' ? (
            <Workspace
              left={single ? (
                <>
                  <PhotoStage key={single.id} src={single.src} step={single.step} faceBox={single.faceBox} report={single.report} overlay={single.analysis?.overlay} />
                </>
              ) : (
                <>
                  <Uploader id="single-upload" onFiles={(f) => { const it = add(f, 1); if (it) run(it); }} />
                  <PrivacyNote mode={mode} />
                </>
              )}
              right={
                <Panel k={status}>
                  {status === 'idle' && <EmptyPanel />}
                  {status === 'scanning' && single && <ProgressPanel step={single.step} label="Scanning your photo" />}
                  {status === 'done' && single?.report && <ResultPanel report={single.report} mode={mode} onReset={reset} reveal />}
                </Panel>
              }
            />
          ) : (
            <CompareView items={items} status={status} ranking={ranking} mode={mode} onAdd={(f) => add(f, 3)} onRemove={remove} onRun={() => { setError(null); run(items); }} onReset={reset} />
          )}
        </div>

        {status === 'idle' && items.length === 0 && <Features />}
      </main>

      <footer className="no-print relative px-4 pb-28 text-center sm:pb-10 text-xs text-muted">
        Scores rate photo quality and presentation only — never looks, age, gender, skin tone or body.
      </footer>

      {view === 'single' && status === 'idle' && (
        <MobileBar><label htmlFor="single-upload" className={barPrimary}><UploadSimple weight="bold" className="h-5 w-5" aria-hidden />Choose a photo</label></MobileBar>
      )}
      {status === 'done' && (
        <MobileBar>
          <button onClick={reset} className={barPrimary}><ArrowCounterClockwise weight="bold" className="h-5 w-5" aria-hidden />{view === 'single' ? 'Try another photo' : 'Start over'}</button>
          <button onClick={() => window.print()} aria-label="Download report" className={barIcon}><DownloadSimple weight="bold" className="h-5 w-5" aria-hidden /></button>
        </MobileBar>
      )}
    </div>
  );
}

function Hero({ view, setView, locked }: { view: View; setView: (v: View) => void; locked: boolean }) {
  const tabs = [
    { id: 'single' as const, label: 'One photo', icon: UserFocus },
    { id: 'compare' as const, label: 'Compare 3', icon: Images },
  ];
  return (
    <div className="flex flex-col items-center gap-5 text-center lg:flex-row lg:items-end lg:justify-between lg:text-left">
      <div>
        <h1 className="text-3xl leading-tight sm:text-5xl">Is this your <span className="text-gradient">best</span> profile photo?</h1>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-body sm:text-lg">A rating out of 10, the reasons behind it, and the fixes worth the most points.</p>
      </div>
      <div role="tablist" aria-label="What to analyse" className="relative inline-flex shrink-0 rounded-full border border-line bg-white/80 p-1 shadow-sm">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={view === id} disabled={locked && view !== id} onClick={() => setView(id)} className={`relative flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition-colors duration-200 disabled:opacity-40 ${view === id ? 'text-white' : 'text-body hover:text-primary'}`}>
            {view === id && <motion.span layoutId="view-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 420, damping: 32 }} />}
            <Icon weight="bold" className="relative h-4 w-4" aria-hidden /><span className="relative">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Features() {
  const items = [
    { icon: LockSimple, title: 'Private by default', text: 'Face, light and background checks run in your browser.' },
    { icon: Scales, title: 'Clear rules, not vibes', text: 'Every point is tied to something measured.' },
    { icon: TrendUp, title: 'Fixes ranked by impact', text: 'See exactly what would raise your score most.' },
  ];
  return (
    <motion.ul initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.08, delayChildren: 0.2 } } }} className="mt-10 grid gap-4 sm:grid-cols-3">
      {items.map(({ icon: Icon, title, text }) => (
        <motion.li key={title} variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }} className="card flex gap-4 p-5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-100 text-primary"><Icon weight="bold" className="h-5 w-5" aria-hidden /></span>
          <div>
            <h2 className="text-base">{title}</h2>
            <p className="mt-0.5 text-sm leading-relaxed text-muted">{text}</p>
          </div>
        </motion.li>
      ))}
    </motion.ul>
  );
}

/** Soft drifting colour blobs. Decorative; frozen under reduced motion. */
function Backdrop() {
  return (
    <div className="no-print pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
      <div className="absolute -left-[10%] -top-[15%] h-[55vmax] w-[55vmax] animate-drift rounded-full bg-[radial-gradient(circle,rgb(251_113_133/0.3),transparent_65%)] blur-2xl" />
      <div className="absolute -right-[15%] top-[10%] h-[50vmax] w-[50vmax] animate-drift rounded-full bg-[radial-gradient(circle,rgb(251_146_60/0.22),transparent_65%)] blur-2xl [animation-delay:-9s]" />
      <div className="absolute bottom-[-20%] left-[20%] h-[45vmax] w-[45vmax] animate-drift rounded-full bg-[radial-gradient(circle,rgb(244_114_182/0.18),transparent_65%)] blur-2xl [animation-delay:-17s]" />
    </div>
  );
}
