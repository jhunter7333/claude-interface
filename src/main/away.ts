// Away mode rules (owner 8 Dec, spec docs/superpowers/specs/2026-12-08-away-mode-design.md): while the owner is away,
// the app may send only these fixed words, at most three times a session, never about production, never into a
// permission prompt or question box, and only to sessions it runs.
import type { Session } from '../shared/types';
import { detectUnfinished } from './detect';

import type { AwayRule, AwayState, StartMark } from '../shared/types';
export type { AwayRule, AwaySent, AwayState, StartMark } from '../shared/types';

export const CAP = 3;
const QUIET_MS = 600_000; // a promise is "stopped" after 10 minutes of nothing
const AGAIN_MS = 120_000; // after a send, give the session two minutes to react

const nameOf = (s: Session) => (s.peerName || s.name || '').toLowerCase();
const working = (s: Session) => s.turnActive || s.state === 'work';
const gone = (s: Session | undefined) => !s || s.ended || !!s.closedAt;

/** The last paragraph's last question is only permission to keep going with its own plan: no alternatives, no
 *  numbered options, no money, nothing about production or deleting. */
export function isContinueAsk(text: string): boolean {
  const tail = text.trim().split(/\n\s*\n/).pop() ?? '';
  if (/\bor\b|\$|(^|\s)\d+[.)]\s|\b(production|prod|promote|delete|drop|remove)\b/i.test(tail)) return false;
  const q = tail.split(/(?<=[.!?])\s+/).filter(x => x.endsWith('?')).pop();
  if (!q) return false;
  return /^(shall|should|can|may) i (continue|carry on|keep going|go on|proceed)\b/i.test(q)
    || /^(do you )?(want|would you like) me to (continue|carry on|keep going|proceed)\b/i.test(q);
}

/** Claude Code's usage-limit stop (real text 8 Dec: "You've hit your weekly limit · resets …"); not the spend limit,
 *  which needs money, not time. */
export function isUsageLimit(text: string): boolean {
  return /usage limit reached|you['’]ve hit your (weekly |session |5-hour |daily |opus |sonnet |usage )?limit\b/i.test(text);
}

export function mentionsProd(s: Session): boolean {
  const m = s.summary;
  const text = [s.lastText, m?.about, m?.headline, m?.next, m?.now].filter(Boolean).join(' ');
  return /\b(prod|production|promote|promoting)\b/i.test(text);
}

export function startMarks(sessions: Session[]): Record<string, StartMark> {
  const out: Record<string, StartMark> = {};
  for (const s of sessions) out[s.id] = {
    state: s.state, done: [...(s.summary?.done ?? [])],
    progress: s.progress ? { done: s.progress.done, total: s.progress.total } : null,
    findings: s.summary?.findings?.length ?? 0,
  };
  return out;
}

/** What to send now: at most one message per session, in rule order wake → continue → reset → promise. */
export function decideAway(prev: Session[], now: Session[], st: AwayState, at: number, limitReset: boolean): { id: string; words: string; rule: AwayRule }[] {
  const out: { id: string; words: string; rule: AwayRule }[] = [];
  const byName = (list: Session[], n: string) => list.find(x => nameOf(x) === n);
  for (const s of now) {
    if (!s.owned || !s.tmuxName || gone(s) || s.turnActive) continue;
    if (s.askKind === 'prompt' || s.askKind === 'question' || s.choice) continue;
    if (mentionsProd(s)) continue;
    const mine = st.sent.filter(x => x.id === s.id);
    if (mine.length >= CAP || mine.some(x => at - x.at < AGAIN_MS)) continue;
    const w = s.waitsOn?.toLowerCase();
    if (s.state === 'wait' && w && !(st.woke[s.id] ?? []).map(x => x.toLowerCase()).includes(w)) {
      const before = byName(prev, w), after = byName(now, w);
      if (before && working(before) && (gone(after) || !working(after!))) {
        out.push({ id: s.id, words: `${before.peerName || before.name} has finished. Carry on with your plan.`, rule: 'wake' });
        continue;
      }
    }
    if (s.state === 'ask' && s.askKind === 'yourTurn' && isContinueAsk(s.lastText)) { out.push({ id: s.id, words: 'Yes, continue.', rule: 'continue' }); continue; }
    if (limitReset && isUsageLimit(s.lastText)) { out.push({ id: s.id, words: 'Carry on.', rule: 'reset' }); continue; }
    // Stopped by Esc partway through: its list still has steps, or its last words lead into one (owner 10 Dec: nothing ran overnight).
    const left = !!s.progress && s.progress.done < s.progress.total;
    if (s.interrupted && (left || detectUnfinished(s.lastText)) && at - s.lastEventAt > QUIET_MS) { out.push({ id: s.id, words: 'Carry on.', rule: 'interrupted' }); continue; }
    if (s.promised && at - s.lastEventAt > QUIET_MS) out.push({ id: s.id, words: 'Carry on.', rule: 'promise' });
  }
  return out;
}
