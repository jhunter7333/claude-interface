// Morning digest (owner 10 Dec): one short push and Mac notification a day. Only card names and counts go in it, never
// transcript text or file paths. Pure; index.ts owns the clock and the sending.
import type { DecisionCounts, Forecast, Session } from '../shared/types';
import type { QueueView } from './queues';
import { displayName, withRealNames } from '../shared/names';
import { isFinished } from '../renderer/status';
import { momentOf, type Alert } from './alerts';

export const DEFAULT_AT = '08:00';

/** "HH:MM" as minutes since midnight; null for "off" or anything unreadable. */
export function parseAt(at: string | undefined): number | null {
  const v = at ?? DEFAULT_AT;
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** The local calendar day as YYYY-MM-DD. */
export const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Send now? Once the set time has passed today and nothing went today; if the Mac slept through it, the first check
 *  later the same day sends. Never twice a day, and never for a day that has already ended. */
export function digestDue(o: { now: number; at: string | undefined; lastDigestDate: string | undefined }): boolean {
  const mins = parseAt(o.at);
  if (mins == null) return false;
  const d = new Date(o.now);
  if (d.getHours() * 60 + d.getMinutes() < mins) return false;
  return o.lastDigestDate !== dayOf(o.now);
}

const list = (names: string[], max = 3) => (names.length > max ? `${names.slice(0, max).join(', ')} and ${names.length - max} more` : names.join(', '));
const clock = (t: number) => { const d = new Date(t), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };

export interface DigestIn { sessions: Session[]; queues: QueueView[]; forecast?: Forecast | null; /** Questions waiting for the owner (10 Dec). */ decisions?: DecisionCounts; /** Last digest, or 24 h ago. */ since: number; now: number }

export function buildDigest(i: DigestIn): Alert {
  const live = withRealNames(i.sessions).filter(s => !s.closedAt && !s.ended);
  const needs = live.filter(s => { const k = momentOf(s); return k === 'ask' || k === 'turn' || k === 'stopped'; });
  const stalled = live.filter(s => s.state === 'stall');
  const done = live.filter(s => isFinished(s) && s.lastEventAt >= i.since);
  const lines: string[] = [];
  if (done.length) lines.push(`Finished: ${done.length} (${list(done.map(displayName))})`);
  if (needs.length) lines.push(`Needs you: ${list(needs.map(displayName))}`);
  if (stalled.length) lines.push(`Stalled: ${list(stalled.map(displayName))}`);
  const dc = i.decisions;
  if (dc && dc.open > 0) lines.push(`Decisions: ${dc.open} waiting${dc.stale ? ` (${dc.stale} over a day)` : ''}`);
  const holds = i.queues.flatMap(q => q.holders.map(h => `${q.name} ${Math.max(0, Math.round((i.now - h.since) / 60_000))} min`));
  if (holds.length) lines.push(`Queues held: ${holds.slice(0, 4).join(', ')}`);
  const f = i.forecast;
  if (f) lines.push(f.lasts || f.runsOutAt == null ? `Week usage lasts until it resets ${clock(f.resetsAt)}` : `Week usage runs out about ${clock(f.runsOutAt)}, resets ${clock(f.resetsAt)}`);
  if (!lines.length) lines.push('Quiet overnight');
  return { id: 'digest', kind: 'digest', title: `Morning · ${needs.length ? `${needs.length} need you` : 'nothing needs you'}`, body: lines.join('\n'), quiet: false };
}
