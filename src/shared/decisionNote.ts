// What to say about the session that filed a decision (owner 10 Dec). Plain functions with no imports: the phone page
// embeds them with toString(), so the Mac and the phone say the same thing.
import type { DecisionView } from './types';

/** The line under an item: closed sessions won't act; idle ones get a nudge when an answer is written. */
export function sessionNote(d: Pick<DecisionView, 'action' | 'askers'>): string {
  const as = d.askers || [];
  if (!as.length) return '';
  // A went-ahead item is acted on by the one that did it (the first asker); a skipped one by any asker still open.
  const acting = d.action === 'went-ahead' ? [as[0]] : as;
  if (acting.every(a => a.state === 'closed')) return 'session closed — it won\'t act on this';
  if (acting.some(a => a.state === 'idle') && !acting.some(a => a.state === 'working')) return 'idle — will be nudged';
  return '';
}
/** Went ahead and the session that did it is closed: nothing will undo it. */
export function closedWentAhead(d: Pick<DecisionView, 'action' | 'askers'>): boolean {
  return d.action === 'went-ahead' && (d.askers || [])[0]?.state === 'closed';
}
export const CLOSED_CONFIRM = 'The session that did this is closed; nothing will undo it. Send anyway?';
