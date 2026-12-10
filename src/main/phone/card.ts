// A session's card for the phone (owner 10 Dec): what the board's card shows, as data, from the same code
// (renderer/cardData). No conversation, nothing from transcripts beyond the summary's own lines, no folder paths.
import type { BoardSnapshot, Session } from '../../shared/types';
import { displayName, modelLabel } from '../../shared/names';
import { badgeText, chipsOf, detailsOf, foldRows, forYouOf, pairOf, progressOf, roleLine, toneOf, type ForYouData, type PairData } from '../../renderer/cardData';
import { doingText } from '../../renderer/recent';

export interface PhoneCard {
  sub: string; badge: string; tone: string; about: string; now: string;
  chips: { c: string; t: string }[]; forYou: ForYouData;
  progress: { kind: 'none' } | { kind: 'team'; meta: string; rows: { name: string; pct: number; fin: boolean; label: string; meta: string }[] }
    | { kind: 'count'; title: string; meta: string; n: number; of: number; cur: string; est: boolean; segs: string[]; rows: { k: string; n: string; t: string; note?: string }[] };
  pair: PairData; details: [string, string, string?][];
}

export function phoneCard(s: Session, b: Pick<BoardSnapshot, 'sessions' | 'lock'>, now: number): PhoneCard {
  const team = s.role === 'lead' && s.group ? b.sessions.filter(m => m.group === s.group && m.id !== s.id && !m.closedAt && !m.ended) : [];
  const names = Object.fromEntries(b.sessions.map(m => [m.id, displayName(m)]));
  const v = { s, now, team, lock: b.lock, names };
  const p = progressOf(v);
  const progress: PhoneCard['progress'] = p.kind === 'count' ? { kind: 'count', title: p.title, meta: p.meta, n: p.n, of: p.of, cur: p.cur, est: p.est, segs: p.segs, rows: foldRows(p.rows) } : p;
  const details = detailsOf(s, now).map(([k, val, c]) => (k === 'model' ? [k, modelLabel(val) || val, c] : [k, val, c]) as [string, string, string?]);
  return {
    sub: roleLine(s).replace(/ · in Ghostty$/, ''), badge: badgeText(s, now), tone: toneOf(s) || 'idle',
    about: s.summary?.about || '', // No summary yet: its status line, never the start of its last message (transcript text stays on the Mac).
    now: s.summary?.now || s.summary?.headline || s.status || '',
    chips: chipsOf(v).map(c => ({ c: c.c, t: c.t })), forYou: forYouOf(s), progress, pair: pairOf(s, doingText(s)), details,
  };
}
