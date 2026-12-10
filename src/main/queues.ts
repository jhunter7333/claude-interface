// Shared queues (owner 10 Dec, docs/handoffs/2026-12-10-shared-queues.md): sessions take a turn on shared things
// (local suites, live tests on dev, dev deploys, CI, flips…) through `dq`; the app keeps the order. Pure.

export interface QueueDef { slots: number; blocks: string[] }

/** Starting queues. Blocks are read both ways: while one is held, the other grants nobody. */
export const DEFS: Record<string, QueueDef> = {
  tests: { slots: 1, blocks: [] },
  live: { slots: 1, blocks: [] },
  deploy: { slots: 1, blocks: ['live'] },
  ci: { slots: 3, blocks: [] },
  flip: { slots: 1, blocks: ['live'] },
  // The DAST lane already holds the heavy lock today, so it and local suites never overlap (my call, 10 Dec).
  dast: { slots: 1, blocks: ['tests'] },
  'db-push': { slots: 1, blocks: [] },
  pg: { slots: 1, blocks: [] },
};
const def = (q: string): QueueDef => DEFS[q] ?? { slots: 1, blocks: [] };
export const conflicts = (a: string, b: string) => a !== b && (def(a).blocks.includes(b) || def(b).blocks.includes(a));

export interface Ticket {
  id: string; queue: string; label: string;
  /** The process whose death ends the ticket: `dq` itself for `run`, the session's claude for `join`. */
  pid: number;
  sessionId: string | null;
  estMs?: number;
  joinedAt: number;
  /** Order in the line; starts as joinedAt, changed by moving up. */
  rank: number;
  grantedAt?: number;
}
export interface QState { tickets: Ticket[]; paused: string[] }
export interface JoinReq { id: string; queue: string; pid: number; sessionId: string | null; label: string; estMs?: number }

export const empty = (): QState => ({ tickets: [], paused: [] });

export function join(st: QState, r: JoinReq, now: number): QState {
  const t: Ticket = { id: r.id, queue: r.queue, label: r.label, pid: r.pid, sessionId: r.sessionId, joinedAt: now, rank: Math.max(now, ...st.tickets.map(x => x.rank + 1)), ...(r.estMs ? { estMs: r.estMs } : {}) };
  return { ...st, tickets: [...st.tickets, t] };
}

export const release = (st: QState, id: string): QState => ({ ...st, tickets: st.tickets.filter(t => t.id !== id) });

export const expire = (st: QState, alive: (pid: number) => boolean): QState => {
  const keep = st.tickets.filter(t => alive(t.pid));
  return keep.length === st.tickets.length ? st : { ...st, tickets: keep };
};

const byRank = (a: Ticket, b: Ticket) => a.rank - b.rank || a.joinedAt - b.joinedAt;

/**
 * Lets in every waiter whose turn it is, in line order across all queues. A waiter is let in when its queue has a free
 * slot, is not paused, and nothing it conflicts with is held. A waiter that cannot go in holds back later waiters in its
 * own queue and in the queues it conflicts with, so a steady run of live tests cannot starve a waiting deploy.
 * `external`: queues held outside dq (a heavy.lock someone else took counts as `tests`).
 */
export function grant(st: QState, now: number, { external = [] as string[] } = {}): QState {
  const count = new Map<string, number>();
  for (const q of external) count.set(q, (count.get(q) ?? 0) + 1);
  for (const t of st.tickets) if (t.grantedAt != null) count.set(t.queue, (count.get(t.queue) ?? 0) + 1);
  const heldQs = () => [...count.entries()].filter(([, n]) => n > 0).map(([q]) => q);
  const stuck = new Set<string>();
  const granted = new Map<string, number>();
  for (const w of st.tickets.filter(t => t.grantedAt == null).sort(byRank)) {
    const q = w.queue;
    const blocked = st.paused.includes(q) || stuck.has(q) || [...stuck].some(s => conflicts(s, q))
      || (count.get(q) ?? 0) >= def(q).slots || heldQs().some(h => conflicts(h, q));
    if (blocked) { if (!st.paused.includes(q)) stuck.add(q); continue; }
    granted.set(w.id, now);
    count.set(q, (count.get(q) ?? 0) + 1);
  }
  if (!granted.size) return st;
  return { ...st, tickets: st.tickets.map(t => (granted.has(t.id) ? { ...t, grantedAt: granted.get(t.id) } : t)) };
}

/** 0 = holding; 1, 2… = place among the waiters of its queue; -1 = unknown. */
export function place(st: QState, id: string): number {
  const t = st.tickets.find(x => x.id === id);
  if (!t) return -1;
  if (t.grantedAt != null) return 0;
  return st.tickets.filter(x => x.queue === t.queue && x.grantedAt == null).sort(byRank).findIndex(x => x.id === id) + 1;
}

/** Swaps a waiter with the one ahead of it. Holders and the first waiter stay put (same state back). */
export function moveUp(st: QState, id: string): QState {
  const t = st.tickets.find(x => x.id === id);
  if (!t || t.grantedAt != null) return st;
  const line = st.tickets.filter(x => x.queue === t.queue && x.grantedAt == null).sort(byRank);
  const i = line.findIndex(x => x.id === id);
  if (i < 1) return st;
  const ahead = line[i - 1];
  return { ...st, tickets: st.tickets.map(x => (x.id === id ? { ...x, rank: ahead.rank } : x.id === ahead.id ? { ...x, rank: t.rank } : x)) };
}

/** The owner may move anyone; a lead session only the workers of its own team (owner 10 Dec). */
export function canMove(st: QState, id: string, by: string, sessions: { id: string; lead: boolean; group: string | null }[]): boolean {
  if (by === 'owner') return true;
  const t = st.tickets.find(x => x.id === id);
  const lead = sessions.find(s => s.id === by && s.lead);
  const of = sessions.find(s => s.id === t?.sessionId);
  return !!(t && lead && lead.group && of && of.group === lead.group);
}

export const setPaused = (st: QState, queue: string, on: boolean): QState =>
  ({ ...st, paused: on ? [...new Set([...st.paused, queue])] : st.paused.filter(q => q !== queue) });

export interface QueueView {
  name: string; slots: number; paused: boolean; blocks: string[];
  holders: { id: string; label: string; sessionId: string | null; since: number; estMs?: number; long: boolean }[];
  waiting: { id: string; label: string; sessionId: string | null; since: number; place: number; etaMs?: number }[];
}
/** A hold is long once it runs half again past its estimate, or past 2 h with none. Flagged only, never broken. */
const longHold = (t: Ticket, now: number) => now - (t.grantedAt ?? now) > (t.estMs ? t.estMs * 1.5 : 2 * 3_600_000);

/** Busy or paused queues, in name order. A waiter's ETA adds what is left of the holders' estimates and the estimates of
 * everyone ahead of it; it is left out when any of those has no estimate. */
export function view(st: QState, now: number): QueueView[] {
  const names = [...new Set([...st.tickets.map(t => t.queue), ...st.paused])].sort();
  return names.map(name => {
    const mine = st.tickets.filter(t => t.queue === name);
    const holders = mine.filter(t => t.grantedAt != null);
    const line = mine.filter(t => t.grantedAt == null).sort(byRank);
    const left = holders.map(h => (h.estMs ? Math.max(0, h.estMs - (now - h.grantedAt!)) : NaN));
    const slots = def(name).slots;
    let ahead = left.length >= slots ? Math.min(...left) : 0;
    const waiting = line.map((t, i) => {
      const row = { id: t.id, label: t.label, sessionId: t.sessionId, since: t.joinedAt, place: i + 1, ...(Number.isFinite(ahead) ? { etaMs: ahead } : {}) };
      ahead += t.estMs ?? NaN;
      return row;
    });
    return { name, slots, paused: st.paused.includes(name), blocks: def(name).blocks,
      holders: holders.map(t => ({ id: t.id, label: t.label, sessionId: t.sessionId, since: t.grantedAt!, ...(t.estMs ? { estMs: t.estMs } : {}), long: longHold(t, now) })), waiting };
  });
}
