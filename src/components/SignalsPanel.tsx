import { CaretDown, Code } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import type { Report } from '../../shared/types';

const fmt = (v: unknown) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : JSON.stringify(v));

/** Every measured number and every reconciliation decision, for the demo and the call. */
export default function SignalsPanel({ report }: { report: Report }) {
  const [open, setOpen] = useState(false);
  const { clip, faceBox, aiDeclared, ...numbers } = report.signals;
  return (
    <div className="no-print card overflow-hidden">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-12 w-full items-center justify-between px-6 py-3 text-left font-bold text-ink">
        <span className="flex items-center gap-2"><Code weight="bold" className="h-4 w-4 text-primary" aria-hidden />Show raw signals</span>
        <motion.span animate={{ rotate: open ? 180 : 0 }}><CaretDown weight="bold" className="h-4 w-4" aria-hidden /></motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }}>
            <div className="space-y-5 border-t border-line/70 px-6 py-5 text-sm">
              <Table title="Measured (MediaPipe + pixels)" rows={{ ...numbers, faceBox }} />
              <Table title={`Labels (CLIP${report.smart === 'on' ? ' + Gemini' : ''}, estimated)`} rows={clip ?? { status: 'CLIP did not run' }} />
              <Table title="AI provenance (file metadata)" rows={aiDeclared} />
              <div>
                <h4 className="font-bold text-ink">Reconciliation decisions</h4>
                {report.notes.length ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5">{report.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                ) : <p className="mt-1 text-muted">None.</p>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Table({ title, rows }: { title: string; rows: object }) {
  return (
    <div>
      <h4 className="font-bold text-ink">{title}</h4>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 font-mono text-[13px]">
        {Object.entries(rows).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="break-all text-body">{fmt(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
