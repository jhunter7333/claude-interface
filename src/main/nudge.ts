// Owner 10 Dec: an answer written for a session that sits idle at its prompt gets one line typed in, so it wakes and the
// UserPromptSubmit hook hands the answer over. Never into a question box, permission prompt or ask state; at most once
// per session per 2 minutes. A session whose turn ended on a plain-text question to the owner (your turn) is nudged too
// (owner 10 Dec: most sessions end that way), with a line telling it to ask that question again so it isn't lost.
import type { Session } from '../shared/types';
import { yourTurn } from '../renderer/status';

export const NUDGE_TEXT = 'You have an answer in Decisions.';
export const NUDGE_TURN_TEXT = 'You have an answer in Decisions. This is not a reply to anything you asked the owner: deal with the answer, then ask your question again at the end.';
export const NUDGE_GAP_MS = 120_000;

/** Live, run by the app (has a tmux pane), at its normal prompt: no turn, no question box, no permission or ask state. */
export function nudgeable(s: Session | undefined): s is Session {
  return !!s && !s.closedAt && !s.ended && s.owned && !!s.tmuxName && !s.turnActive && !s.choice
    && (s.state === 'idle' || s.state === 'ready' || s.state === 'wait');
}

export class Nudger {
  private last = new Map<string, number>();
  constructor(private send: (id: string, text: string) => unknown, private now: () => number = Date.now) {}
  /** Nudges each asking session that can take it; returns the ids nudged. */
  nudge(ids: string[], sessions: Session[]): string[] {
    const out: string[] = [];
    for (const id of new Set(ids)) {
      const s = sessions.find(x => x.id === id);
      if (!nudgeable(s)) continue;
      const t = this.now();
      if (t - (this.last.get(id) ?? -Infinity) < NUDGE_GAP_MS) continue;
      this.last.set(id, t);
      void this.send(id, yourTurn(s) ? NUDGE_TURN_TEXT : NUDGE_TEXT);
      out.push(id);
    }
    return out;
  }
}
