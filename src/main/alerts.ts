// Mac alerts (owner 10 Dec, handoff docs/handoffs/2026-12-10-phone-alerts.md, stage 1): a notification when a session
// starts needing you, so you find out without watching the board. Uses the board's own rules (renderer/status, pure),
// so an alert and the Needs you list never disagree.
import type { AlertLevel, Forecast, Session } from '../shared/types';
import { displayName, withRealNames } from '../shared/names';
import { isFinished, stoppedShort, stoppedWhy, yourTurn } from '../renderer/status';

export type AlertKind = 'ask' | 'stall' | 'stopped' | 'turn' | 'finished' | 'usage' | 'digest';
export type { AlertLevel };
export interface Alert { id: string; kind: AlertKind; /** The card's name. */ title: string; /** What happened, in plain words. */ body: string; /** No sound. */ quiet: boolean }

/** What a session needs from you right now, if anything; the first that applies. */
export function momentOf(s: Session): Exclude<AlertKind, 'usage' | 'digest'> | null {
  if (s.closedAt || s.ended) return null;
  if (s.state === 'ask') return 'ask';
  if (s.state === 'stall') return 'stall';
  if (stoppedShort(s)) return 'stopped';
  if (yourTurn(s)) return 'turn';
  if (isFinished(s)) return 'finished';
  return null;
}

const plain = (t: string) => t.replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim();
const clip = (t: string, n = 140) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

function bodyOf(s: Session, kind: Exclude<AlertKind, 'usage' | 'digest'>, now: number): string {
  switch (kind) {
    case 'ask': {
      const q = plain(s.questions[0]?.text || s.choice?.questions[0]?.question || '');
      const lead = s.askKind === 'prompt' ? 'Has a prompt open' : 'Asks';
      return q ? `${lead}: ${clip(q)}` : lead === 'Asks' ? 'Asks you something' : lead;
    }
    case 'stall': return `Quiet mid-step for ${Math.max(1, Math.round((now - s.lastEventAt) / 60_000))} min`;
    case 'stopped': return stoppedWhy(s);
    case 'turn': { const w = plain(s.summary?.forYou?.[0] ?? ''); return w ? `Your turn · ${clip(w, 110)}` : 'Your turn'; }
    case 'finished': return 'Finished';
  }
}

/** The alerts to send for one board change: each session that has just started needing you (pure). A session new to the
 *  board counts from nothing. */
export function alertsFor(prev: Session[], next: Session[], now: number): Alert[] {
  const before = new Map(prev.map(s => [s.id, momentOf(s)]));
  const out: Alert[] = [];
  for (const s of withRealNames(next)) {
    const kind = momentOf(s);
    if (!kind || before.get(s.id) === kind) continue;
    out.push({ id: s.id, kind, title: displayName(s), body: bodyOf(s, kind, now), quiet: kind === 'finished' });
  }
  return out;
}

const clock = (t: number) => { const d = new Date(t), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };

/** Weekly usage runs out within the hour, before it resets. */
export function usageAlert(f: Forecast | null | undefined, now: number): Alert | null {
  if (!f || f.lasts || f.runsOutAt == null || f.runsOutAt - now > 3_600_000) return null;
  return { id: 'usage', kind: 'usage', title: 'Usage', body: `Runs out about ${clock(f.runsOutAt)}, resets ${clock(f.resetsAt)}`, quiet: false };
}

export const REPEAT_MS = 2 * 60_000;
export interface GateOpts { level: AlertLevel; now: number; /** Last alert sent per session: kept between calls. */ mem: Map<string, { kind: AlertKind; at: number }>; /** You are looking at this session right now. */ viewing: (id: string) => boolean }

/** Which alerts actually go out: the setting, nothing for a session you are looking at, and never the same alert for a
 *  session twice within 2 minutes. */
export function gate(alerts: Alert[], o: GateOpts): Alert[] {
  if (o.level === 'off') return [];
  return alerts.filter(a => {
    if (a.kind === 'finished' && o.level !== 'all') return false;
    if (o.viewing(a.id)) return false;
    const last = o.mem.get(a.id);
    if (last && last.kind === a.kind && o.now - last.at < REPEAT_MS) return false;
    o.mem.set(a.id, { kind: a.kind, at: o.now });
    return true;
  });
}

/** Keeps what alerting needs between board changes: the last snapshot, a quiet first minute after start (it only learns,
 *  so a restart never alerts for sessions already waiting), usage alerting once per entry into its last hour, and the
 *  2-minute memory. */
export class AlertWatcher {
  private prev: Session[] | null = null;
  private usageOn = false;
  private mem: GateOpts['mem'] = new Map();
  constructor(private o: { startedAt: number; level: () => AlertLevel; viewing: (id: string) => boolean; quietMs?: number }) {}
  step(b: { sessions: Session[]; forecast?: Forecast | null }, now: number): Alert[] {
    const fresh = this.prev ? alertsFor(this.prev, b.sessions, now) : [];
    this.prev = b.sessions;
    const u = usageAlert(b.forecast, now);
    const usage = u && !this.usageOn ? [u] : [];
    this.usageOn = !!u;
    if (now - this.o.startedAt < (this.o.quietMs ?? 60_000)) return [];
    return gate([...fresh, ...usage], { level: this.o.level(), now, mem: this.mem, viewing: this.o.viewing });
  }
}
