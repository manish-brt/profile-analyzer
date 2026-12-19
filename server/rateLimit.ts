// Caps how many photos may go to Gemini, so a public URL can't drain the API key.
// shortcut: memory only, per server instance. Vercel may run several instances and restarts reset counts,
// so the true ceiling is these limits × instances. Move the counters to Upstash Redis / Vercel KV if abuse shows up.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const PER_IP_PER_HOUR = 20;
export const PER_DAY = 300;

const byIp = new Map<string, number[]>(); // ip -> times of recent Smart photos
let day = { start: 0, count: 0 };

/** Reserve `n` Smart photos for this IP. Returns false (and reserves nothing) when over a limit. */
export function allowSmart(ip: string, n: number, now = Date.now()): boolean {
  if (now - day.start >= DAY) day = { start: now, count: 0 };
  const recent = (byIp.get(ip) ?? []).filter((t) => now - t < HOUR);
  if (recent.length + n > PER_IP_PER_HOUR || day.count + n > PER_DAY) {
    byIp.set(ip, recent);
    return false;
  }
  for (let i = 0; i < n; i++) recent.push(now);
  byIp.set(ip, recent);
  day.count += n;
  if (byIp.size > 10_000) for (const [k, ts] of byIp) if (!ts.some((t) => now - t < HOUR)) byIp.delete(k); // keep memory bounded
  return true;
}

/** For tests only. */
export function resetLimits() {
  byIp.clear();
  day = { start: 0, count: 0 };
}
