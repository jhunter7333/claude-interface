// What a session's summary says about its state, beyond the hooks: finished, or waiting on the owner while idle (owner 7 Dec).
import type { Finished, Session } from '../shared/types';

/** Words a session uses when its own work is over. Checked only when the summary gave no receipt. */
const DONE = /\b((work|everything|session|it) (is )?(now )?(complete|completed|done|finished)|all (the )?(work|tasks) (is |are )?(done|complete)|all done|nothing (is )?left|safe to close)\b/i;
const NO_NEXT = /^(—|-|none|nothing\b|no next)/i;

// A test it started is still running: not over yet (9 Dec: a card said Finished with its test bar going).
const busy = (s: Session) => s.turnActive || s.state === 'work' || s.state === 'ask' || s.state === 'stall' || s.agents.some(a => a.endedAt == null) || s.pending.some(p => p.kind === 'job' && !!p.test);

/** The finished receipt: the summary's own, else one built from its Done list when it plainly says the work is complete. */
export function receipt(s: Session): Finished | null {
  const sum = s.summary;
  if (!sum) return null;
  if (sum.finished) return sum.finished;
  const next = (sum.next ?? '').trim();
  return DONE.test(sum.now || sum.headline || '') && (!next || NO_NEXT.test(next)) ? { did: sum.done ?? [], left: sum.forYou ?? [], later: [] } : null;
}

/** The turn ended after its last summary, so a new one is on its way (owner 9 Dec: the card went by the old one). */
const summaryDue = (s: Session) => !s.turnActive && (!s.summary || s.summary.at < s.since);
/** Its last paragraph asks the owner for something: a question, or "say go". An "if you'd rather …, say so" does not. */
export const asksOwner = (text: string | null | undefined) => {
  const last = (text ?? '').trim().split(/\n\s*\n/).pop()?.trim() ?? '';
  return /\?["”’)]*$/.test(last) || /\b(say go|give me the go|your call|which (one|would you)|do you want me to)\b/i.test(last);
};
const askingNow = (s: Session) => summaryDue(s) && asksOwner(s.lastText);

/** Its last words say it carries on after the owner's part ("Then I'll…", "Once you have…, I'll…"): it is their turn,
 *  not finished (owner 10 Dec: Phone Alerts Rollout said Finished and Safe to close with more to build). */
// …or "I'll start the signups when Client Corrections says done": it waits, it is not finished (owner 10 Dec).
const carriesOn = (t = '') => { const end = t.slice(-600);
  return /\b(then|next|after (that|you|this)|once (you|that|it)[^.?!]*),? I['’](ll|m going to)\b/i.test(end)
    || /\bI['’](ll|m going to) [^.?!\n]*\b(when|once|as soon as|after)\b/i.test(end); };
export const isFinished = (s: Session) => !busy(s) && !!receipt(s) && !askingNow(s) && !carriesOn(s.lastText) && !(s.state === 'wait' && !!s.waitsOn);

/** Turn over, nothing it is really waiting on, not finished, and the summary lists something for the owner: it is waiting on
 *  them. A bare background shell ('shell' record) does not count as waiting (owner 7 Dec). */
const quiet = (s: Session) => s.state === 'idle' || (s.state === 'wait' && !s.pending.length && (s.liveStatus === 'shell' || s.waitsOn === 'background job running'));
/** Its turn just ended and the summary that says Finished or not is on its way: at most 3 minutes, so a lost one can't hold it. */
export const settling = (s: Session, now = Date.now()) => summaryDue(s) && now - s.since < 180_000;
/** Idle is not a state once a session has worked (owner 9 Dec): with nothing pending, not finished and not waiting on
 *  anything, nothing happens until the owner writes, so it is their turn. */
/** "In order, from here: 1. … 2. …" and then the turn ended: a list of what it would do, never started (owner 10 Dec). */
const listedPlan = (t: string) => /\b(from here|in order|next steps?|my plan|here['’]?s the plan)\b/i.test(t) && /(^|\n)\s*1[.)]\s/.test(t);
/** Stopped (owner 10 Dec): its turn is over partway through, for no reason it gave. Not finished, asking nothing, waiting on
 *  nothing real; it was stopped by Esc, said it would carry on, left its task list unfinished, or listed steps it never began. */
export const stoppedShort = (s: Session) => {
  if (s.turnActive || s.agents.some(a => a.endedAt == null) || s.pending.length || isFinished(s) || settling(s)) return false;
  if (!(s.state === 'idle' || (s.promised && (s.state === 'wait' || s.state === 'stall')))) return false;
  if (s.summary?.forYou?.length || asksOwner(s.lastText)) return false;
  const left = !!s.progress && s.progress.done < s.progress.total;
  return !!s.interrupted || s.promised || left || listedPlan(s.lastText ?? '');
};
/** Why a Stopped card stopped, in plain words. */
export const stoppedWhy = (s: Session): string => {
  const left = s.progress && s.progress.done < s.progress.total ? `${s.progress.total - s.progress.done} of ${s.progress.total} tasks left` : '';
  if (s.interrupted) return `Stopped by Esc${left ? ` · ${left}` : ''}`;
  if (s.promised) return 'Said it would carry on, then stopped';
  if (listedPlan(s.lastText ?? '')) return "Listed its next steps but didn't start them";
  return `Stopped with ${left}`;
};
export const yourTurn = (s: Session) => quiet(s) && !busy(s) && !isFinished(s) && !stoppedShort(s)
  && (!!s.summary?.forYou?.length || askingNow(s) || (s.state === 'idle' && !!s.lastText && !settling(s)));
