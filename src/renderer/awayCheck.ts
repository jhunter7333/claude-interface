// Before you go (owner 10 Dec: a session sat stopped all night): every session that won't simply keep working, what will
// happen to it while you are away, and whether sleep mode deals with it (ok) or you need to act now. Uses the sleep
// rules' own checks (pure, from the main side) so this list and what sleep mode does never disagree.
import type { Forecast, Session } from '../shared/types';
import { displayName } from '../shared/names';
import { mentionsProd } from '../main/away';
import { detectUnfinished } from '../main/detect';
import { isFinished, stoppedShort, stoppedWhy, yourTurn } from './status';

export interface CheckLine { id: string; name: string; /** What is going on. */ what: string; /** What happens overnight. */ then: string; /** Sleep mode deals with it; false: act before you go. */ ok: boolean }

const clock = (t: number) => { const d = new Date(t), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const firstLine = (s: Session) => (s.questions[0]?.text || s.summary?.forYou?.[0] || (s.lastText || s.status).trim().split(/(?<=[.!?])\s|\n/)[0] || '').replace(/\*\*|`/g, '');

export function awayCheck(sessions: Session[], forecast?: Forecast | null, now = Date.now()): CheckLine[] {
  const live = sessions.filter(s => !s.closedAt && !s.ended);
  const names = new Set(live.map(s => displayName(s).toLowerCase()).concat(live.map(s => (s.peerName ?? '').toLowerCase()).filter(Boolean)));
  const out: CheckLine[] = [];
  for (const s of live) {
    if (isFinished(s)) continue;
    const name = displayName(s);
    const line = (what: string, then: string, ok: boolean) => out.push({ id: s.id, name, what, then, ok });
    if (s.state === 'ask') { line(`${s.askKind === 'prompt' ? 'Has a prompt open' : 'Asks you'}: ${firstLine(s)}`, 'It waits until you answer', false); continue; }
    if (s.state === 'stall' && s.turnActive) { line('Stalled mid-step', 'Check it before you go', false); continue; }
    if (stoppedShort(s)) {
      const why = stoppedWhy(s);
      const left = !!s.progress && s.progress.done < s.progress.total;
      const rule = s.promised || (!!s.interrupted && (left || detectUnfinished(s.lastText)));
      if (!s.owned || !s.tmuxName) line(why, "It runs in Ghostty, so I can't message it", false);
      else if (mentionsProd(s)) line(why, "It mentions production, so I won't message it", false);
      else if (rule) line(why, "I'll tell it to carry on", true);
      else line(why, 'Tell it to start before you go', false);
      continue;
    }
    if (yourTurn(s)) { line(`Your turn: ${firstLine(s)}`, 'Nothing happens until you reply', false); continue; }
    if (s.state === 'wait' && s.waitsOn && !s.pending.length) {
      // A timed wake ("wakes ~09:20") wakes itself (10 Dec: it was flagged).
      if (/^(wakes|until)\b|\d{1,2}[:.]\d{2}/i.test(s.waitsOn)) line(s.waitsOn[0].toUpperCase() + s.waitsOn.slice(1), 'It wakes itself', true);
      else if (names.has(s.waitsOn.toLowerCase())) line(`Waits on ${s.waitsOn}`, "I'll wake it when that finishes", true);
      else line(`Waits on ${s.waitsOn}`, 'Nothing wakes it if that never happens', false);
    }
  }
  out.sort((a, b) => Number(a.ok) - Number(b.ok));
  if (forecast?.runsOutAt && !forecast.lasts && forecast.runsOutAt - now < 12 * 3_600_000)
    out.push({ id: 'usage', name: 'Usage', ok: true, what: `Runs out about ${clock(forecast.runsOutAt)}, resets ${clock(forecast.resetsAt)}`, then: "I'll tell stopped sessions to carry on then" });
  return out;
}
