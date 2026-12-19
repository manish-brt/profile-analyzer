import { Brain, LockSimple } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import type { Mode } from '../../shared/types';

export default function Header({ mode, setMode, smartAvailable, locked = false }: { mode: Mode; setMode: (m: Mode) => void; smartAvailable: boolean; locked?: boolean }) {
  const options = [
    { id: 'private' as const, label: 'Private', icon: LockSimple, hint: 'Photo never leaves your device' },
    { id: 'smart' as const, label: 'Smart', icon: Brain, hint: smartAvailable ? 'Adds Google Gemini checks; photo sent, not stored' : 'Smart mode needs a Gemini API key on the server' },
  ];
  return (
    <header className="no-print sticky top-0 z-20 border-b border-line/60 bg-white/70 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-3 sm:px-6">
        <a href="/" className="flex items-center gap-2.5" aria-label="DatePe Photo Analyzer home">
          <img src="/icon.svg" alt="" className="h-9 w-9 drop-shadow-[0_6px_12px_rgb(242_41_91/0.35)]" />
          <span className="whitespace-nowrap leading-tight">
            <span className="block text-lg font-semibold text-primary">DatePe</span>
            <span className="block text-xs font-semibold text-muted">Photo Analyzer</span>
          </span>
        </a>

        <div role="radiogroup" aria-label="Analysis mode" className="relative flex rounded-full border border-line bg-rose-50/80 p-1">
          {options.map(({ id, label, icon: Icon, hint }) => {
            const active = mode === id;
            const disabled = (id === 'smart' && !smartAvailable) || (locked && !active);
            return (
              <button
                key={id}
                role="radio"
                aria-checked={active}
                disabled={disabled}
                title={hint}
                aria-label={`${label} mode`}
                onClick={() => setMode(id)}
                className={`relative flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold sm:px-4 transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${active ? 'text-white' : 'text-body hover:text-primary'}`}
              >
                {active && (
                  <motion.span layoutId="mode-pill" className="absolute inset-0 rounded-full bg-primary shadow-md" transition={{ type: 'spring', stiffness: 420, damping: 32 }} />
                )}
                <Icon weight="bold" className="relative h-4 w-4" aria-hidden />
                <span className="relative">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
      {/* Smart mode sends a photo off the device: say so where it can't be missed. */}
      <AnimatePresence initial={false}>
        {mode === 'smart' && (
          <motion.div role="status" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden bg-ink text-white">
            <p className="mx-auto flex max-w-6xl items-center justify-center gap-2 px-4 py-2 text-center text-sm font-medium">
              <Brain weight="bold" className="h-4 w-4 shrink-0 text-secondary" aria-hidden />
              A small copy goes to Google Gemini for extra checks, not stored.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
