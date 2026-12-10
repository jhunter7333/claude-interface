// Terminal names belong to one session for good (owner 10 Dec: new sessions were given an old session's freed name,
// and the old card then opened, resumed into, and could /exit the new session). Pure.
import type { SessionMeta } from '../shared/types';

/** Of the records sharing a terminal name, every one but the most recently active. */
export function staleHolders(list: { id: string; tmuxName: string | null | undefined; lastEventAt: number }[]): string[] {
  const by = new Map<string, { id: string; lastEventAt: number }[]>();
  for (const s of list) if (s.tmuxName) by.set(s.tmuxName, [...(by.get(s.tmuxName) ?? []), s]);
  const out: string[] = [];
  for (const group of by.values()) if (group.length > 1) out.push(...group.sort((a, b) => b.lastEventAt - a.lastEventAt).slice(1).map(s => s.id));
  return out;
}

/** Every name any record has held, closed ones included: a new session never takes one. */
export const usedNames = (meta: Record<string, SessionMeta>): string[] => [...new Set(Object.values(meta).map(m => m.tmuxName).filter((n): n is string => !!n))];
