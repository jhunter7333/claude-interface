import { useEffect, useState } from 'preact/hooks';
import { yourTurn, stoppedShort } from './status';
import { withRealNames } from '../shared/names';
import type { BoardSnapshot, DashApi, Session, SessionState } from '../shared/types';

const ORDER: SessionState[] = ['ask', 'stall', 'work', 'wait', 'ready', 'idle'];
const byBoard = (a: Session, b: Session) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.since - b.since;
/** Stable card order (owner 6 Dec: cards change in place, never jump): by name, then id. */
const byName = (a: Session, b: Session) => (a.name || a.project || a.id).localeCompare(b.name || b.project || b.id, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);

export interface Sections {
  needs: Session[];
  groups: { name: string; lead: Session | null; members: Session[]; progress: { done: number; total: number } | null }[];
  other: Session[];
  closed: Session[];
}

/** Splits sessions into the board's sections (pure). */
export function sections(all: Session[]): Sections {
  const open = all.filter(s => !s.closedAt && !s.ended);
  const solo = open.filter(s => !s.group).sort(byName);
  const names = [...new Set(open.filter(s => s.group).map(s => s.group!))];
  const needsYou = (s: Session) => s.state === 'ask' || s.state === 'stall' || yourTurn(s) || stoppedShort(s);
  return {
    // The left column's Needs you list; the cards themselves stay where they are.
    needs: open.filter(needsYou).sort(byBoard),
    groups: names.map(name => {
      const g = open.filter(s => s.group === name).sort(byName);
      const withP = g.filter(s => s.progress);
      const progress = withP.length ? { done: withP.reduce((n, s) => n + s.progress!.done, 0), total: withP.reduce((n, s) => n + s.progress!.total, 0) } : null;
      return { name, lead: g.find(s => s.lead) ?? null, members: g.filter(s => !s.lead), progress };
    }),
    other: solo,
    closed: all.filter(s => s.closedAt || s.ended).sort((a, b) => (b.closedAt ?? b.lastEventAt) - (a.closedAt ?? a.lastEventAt)),
  };
}

export const dash = (): DashApi | undefined => (globalThis as any).dash?.onSnapshot ? (globalThis as any).dash : undefined;
const EMPTY: BoardSnapshot = { sessions: [], limits: { fiveHour: null, sevenDay: null }, at: 0 };

export function useBoard(): { snapshot: BoardSnapshot; sections: Sections } {
  const [snapshot, set] = useState<BoardSnapshot>(EMPTY);
  // Every text on the board uses the cards' names, never Claude Code's own (acme-repo-0d), owner 9 Dec.
  useEffect(() => dash()?.onSnapshot(b => set({ ...b, sessions: withRealNames(b.sessions) })), []);
  return { snapshot, sections: sections(snapshot.sessions) };
}
