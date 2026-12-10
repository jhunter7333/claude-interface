// Weekly usage forecast (spec section 4): a straight-line fit over the last three hours of samples, against the
// weekly reset time from Claude Code's status line.
import type { Forecast } from '../shared/types';

const WINDOW = 3 * 3_600_000, MIN_SPAN = 30 * 60_000;

export function forecast(samples: { at: number; pct: number }[], now: number, resetsAt: number | null): Forecast | null {
  if (resetsAt == null) return null;
  const xs = samples.filter(s => s.at >= now - WINDOW && s.at <= now);
  if (xs.length < 2 || xs[xs.length - 1].at - xs[0].at < MIN_SPAN) return null;
  const n = xs.length, mx = xs.reduce((a, s) => a + s.at, 0) / n, my = xs.reduce((a, s) => a + s.pct, 0) / n;
  const num = xs.reduce((a, s) => a + (s.at - mx) * (s.pct - my), 0), den = xs.reduce((a, s) => a + (s.at - mx) ** 2, 0);
  const slope = den ? num / den : 0; // percent per ms
  const perHour = Math.max(0, slope * 3_600_000);
  if (slope <= 0) return { runsOutAt: null, resetsAt, lasts: true, perHour };
  const runsOutAt = now + Math.max(0, 100 - xs[n - 1].pct) / slope;
  return { runsOutAt, resetsAt, lasts: runsOutAt >= resetsAt, perHour };
}

/** Each session's share of the last hour's spend, times how fast the week is going: percent of the week an hour
 *  (owner 10 Dec). Only sessions that spent something in the hour are listed. */
export function perSession(logs: Record<string, { at: number; w: number }[]>, perHour: number, now: number): Record<string, number> {
  const hour = Object.fromEntries(Object.entries(logs).map(([id, xs]) => [id, xs.filter(x => x.at > now - 3_600_000).reduce((a, x) => a + x.w, 0)]));
  const total = Object.values(hour).reduce((a, w) => a + w, 0);
  if (!total || perHour <= 0) return {};
  return Object.fromEntries(Object.entries(hour).filter(([, w]) => w > 0).map(([id, w]) => [id, (w / total) * perHour]));
}
