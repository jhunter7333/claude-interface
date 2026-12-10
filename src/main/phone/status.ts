// What the phone page and widget may read (owner 10 Dec): open sessions with name, state word, one line, needs-you flag
// and progress, and usage. Nothing else: no transcript text, paths or anything from ~/.claude.
import type { BoardSnapshot, DecisionView, Session } from '../../shared/types';
import { displayName, withRealNames } from '../../shared/names';
import { stoppedWhy } from '../../renderer/status';
import { momentOf } from '../alerts';
import { phoneCard, type PhoneCard } from './card';

export interface PhoneSession { id: string; name: string; state: string; line: string; needsYou: boolean; progress: { done: number; total: number } | null; /** When it entered this state. */ since: number;
  /** The board card's contents for the phone app (owner 10 Dec). */ card?: PhoneCard }
/** The pile as the Mac drawer shows it (owner 10 Dec): questions, recommendations, options, age and who asked. No transcript text or paths. */
export interface PhoneDecisions { open: number; stale: number; items: DecisionView[]; answeredToday: { count: number; rules: number } }
export interface PhoneStatus { sessions: PhoneSession[]; decisions: PhoneDecisions; usage: { weekPct: number | null; fiveHourPct: number | null; runsOutAt: number | null; resetsAt: number | null }; at: number }

const WORD = { ask: 'Asks', stall: 'Stalled', stopped: 'Stopped', turn: 'Your turn', finished: 'Finished' } as const;
const BY_STATE: Record<Session['state'], string> = { ask: 'Asks', stall: 'Stalled', work: 'Working', wait: 'Waiting', ready: 'Ready', idle: 'Idle' };
const plain = (t: string) => t.replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim();
const clip = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

function row(s: Session, b: Pick<BoardSnapshot, 'sessions' | 'lock'>, now: number): PhoneSession {
  const m = momentOf(s);
  const line = m === 'ask' ? s.questions[0]?.text || s.choice?.questions[0]?.question || ''
    : m === 'stopped' ? stoppedWhy(s)
    : m === 'turn' ? s.summary?.forYou?.[0] || ''
    : s.summary?.now || s.summary?.headline || s.status || '';
  return { id: s.id, name: displayName(s), state: m ? WORD[m] : BY_STATE[s.state], line: clip(plain(line)), needsYou: !!m && m !== 'finished',
    progress: s.progress ? { done: s.progress.done, total: s.progress.total } : null, since: s.since, card: phoneCard(s, b, now) };
}

export function phoneStatus(b: Pick<BoardSnapshot, 'sessions' | 'limits' | 'forecast' | 'lock' | 'decisions'>, now: number): PhoneStatus {
  const all = withRealNames(b.sessions);
  const rows = all.filter(s => !s.closedAt && !s.ended).map(s => row(s, { sessions: all, lock: b.lock }, now));
  rows.sort((x, y) => Number(y.needsYou) - Number(x.needsYou) || x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }));
  const dec = b.decisions;
  const decisions: PhoneDecisions = { open: dec?.counts.open ?? 0, stale: dec?.counts.stale ?? 0, items: dec?.items ?? [], answeredToday: dec?.answeredToday ?? { count: 0, rules: 0 } };
  return { sessions: rows, decisions, usage: { weekPct: b.limits.sevenDay, fiveHourPct: b.limits.fiveHour, runsOutAt: b.forecast?.runsOutAt ?? null, resetsAt: b.forecast?.resetsAt ?? null }, at: now };
}
