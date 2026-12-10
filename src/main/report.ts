// The I'm back report (spec section 3): built from what each session looked like when the owner left, the away log
// and the board now, so it never depends on a model being right.
import type { AwayReport, AwayState, Session } from '../shared/types';
import { displayName, withRealNames } from '../shared/names';
export type { AwayReport } from '../shared/types';

export function buildReport(st: AwayState, seen: Session[], at: number, week: number | null): AwayReport {
  const now = withRealNames(seen); // the cards' names in every line (owner 9 Dec)
  const live = now.filter(s => !s.closedAt && !s.ended);
  const done: AwayReport['done'] = [];
  for (const s of now) {
    const m = st.start[s.id];
    const items = (s.summary?.done ?? []).filter(d => !m?.done.includes(d));
    const gained = Math.max(0, (s.progress?.done ?? 0) - (m?.progress?.done ?? 0));
    const fin = s.state === 'ready' || !!s.summary?.finished;
    const finished = fin && !(m && (m.state === 'ready'));
    if (items.length || (m && gained) || finished) done.push({ id: s.id, name: displayName(s), items, gained: m ? gained : 0, finished });
  }
  return {
    kind: st.kind, since: st.since, until: at, done,
    needs: live.filter(s => s.state === 'ask').map(s => ({ id: s.id, name: displayName(s), what: s.questions[0]?.text || s.summary?.needs || s.status || 'needs you' })),
    left: live.filter(s => s.progress && s.progress.done < s.progress.total).map(s => ({ id: s.id, name: displayName(s), done: s.progress!.done, total: s.progress!.total })),
    sent: st.sent, week: { from: st.week, to: week },
  };
}
