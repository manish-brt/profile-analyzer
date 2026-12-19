import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { useEffect } from 'react';
import type { Verdict } from '../../shared/types';

const VERDICT_COLOR: Record<Verdict, string> = {
  use: 'var(--color-good)',
  maybe: 'var(--color-warn)',
  dont: 'var(--color-bad)',
  blocked: 'var(--color-muted)',
  notprofile: '#7c3aed',
};

/** Animated score ring: the arc sweeps and the number counts up together. */
export default function ScoreRing({ score, verdict, size = 168 }: { score: number | null; verdict: Verdict; size?: number }) {
  const stroke = size * 0.075;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const value = useMotionValue(0);
  const offset = useTransform(value, (v) => c * (1 - v / 10));
  const label = useTransform(value, (v) => v.toFixed(1));

  useEffect(() => {
    const a = animate(value, score ?? 0, { duration: 1.2, ease: [0.22, 1, 0.36, 1], delay: 0.15 });
    return a.stop;
  }, [score, value]);

  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} role="img" aria-label={score === null ? 'Not rated' : `Score ${score} out of 10`}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id={`ring-${verdict}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={VERDICT_COLOR[verdict]} />
            <stop offset="100%" stopColor={verdict === 'use' ? '#10b981' : verdict === 'maybe' ? '#f59e0b' : verdict === 'dont' ? '#fb7185' : verdict === 'notprofile' ? '#a78bfa' : '#94a3b8'} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ffe4e6" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={`url(#ring-${verdict})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} style={{ strokeDashoffset: offset }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center" aria-hidden>
        <div>
          {score === null ? (
            <span className="font-display text-3xl text-muted">—</span>
          ) : (
            <motion.span className="font-display tabular-nums text-ink" style={{ fontSize: size * 0.27 }}>{label}</motion.span>
          )}
          {size >= 100 && <div className="text-xs font-semibold tracking-wide text-muted">out of 10</div>}
        </div>
      </div>
    </div>
  );
}
