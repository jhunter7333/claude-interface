import { test, expect } from 'vitest';
import { DEFS, empty, join, grant, release, expire, moveUp, place, canMove, type QState } from '../../src/main/queues';

const j = (st: QState, queue: string, id: string, at: number, extra: Partial<{ pid: number; sessionId: string | null; label: string; estMs: number }> = {}) =>
  join(st, { id, queue, pid: extra.pid ?? 100, sessionId: extra.sessionId ?? null, label: extra.label ?? id, estMs: extra.estMs }, at);
const held = (st: QState) => st.tickets.filter(t => t.grantedAt != null).map(t => t.id).sort();

test('the starting queues and their blocks (owner 10 Dec)', () => {
  expect(Object.keys(DEFS).sort()).toEqual(['ci', 'dast', 'db-push', 'deploy', 'flip', 'live', 'pg', 'tests']);
  expect(DEFS.deploy.blocks).toContain('live');
  expect(DEFS.flip.blocks).toContain('live');
  expect(DEFS.dast.blocks).toContain('tests');
});

test('one holder at a time, first come first served', () => {
  let st = j(j(empty(), 'tests', 'a', 1), 'tests', 'b', 2);
  st = grant(st, 10);
  expect(held(st)).toEqual(['a']);
  expect(place(st, 'b')).toBe(1);
  st = grant(release(st, 'a'), 20);
  expect(held(st)).toEqual(['b']);
});

test('blocks work both ways: a held deploy keeps live waiting, and a held live keeps deploy waiting', () => {
  let st = grant(j(empty(), 'deploy', 'd', 1), 5);
  st = grant(j(st, 'live', 'l', 2), 6);
  expect(held(st)).toEqual(['d']);
  st = grant(j(release(st, 'd'), 'deploy', 'd2', 7), 8);
  expect(held(st)).toEqual(['l']);
});

test('an earlier waiter is not starved: a later live does not jump a deploy that waits behind a live', () => {
  let st = grant(j(empty(), 'live', 'l1', 1), 2);
  st = j(j(st, 'deploy', 'd', 3), 'live', 'l2', 4);
  st = grant(release(st, 'l1'), 5);
  expect(held(st)).toEqual(['d']);
});

test('unrelated queues run side by side, and ci takes up to three', () => {
  let st = empty();
  for (const [q, id, at] of [['tests', 't', 1], ['ci', 'c1', 2], ['ci', 'c2', 3], ['ci', 'c3', 4], ['ci', 'c4', 5]] as const) st = j(st, q, id, at);
  expect(held(grant(st, 9))).toEqual(['c1', 'c2', 'c3', 't']);
});

test('a heavy lock someone else holds counts as tests being held', () => {
  const st = grant(j(empty(), 'tests', 't', 1), 2, { external: ['tests'] });
  expect(held(st)).toEqual([]);
  expect(held(grant(j(empty(), 'dast', 'x', 1), 2, { external: ['tests'] }))).toEqual([]);
});

test('a paused queue grants nobody', () => {
  expect(held(grant({ ...j(empty(), 'live', 'l', 1), paused: ['live'] }, 2))).toEqual([]);
});

test('a ticket whose process died is dropped, holder or waiter', () => {
  let st = grant(j(j(empty(), 'tests', 'a', 1, { pid: 1 }), 'tests', 'b', 2, { pid: 2 }), 3);
  st = expire(st, pid => pid !== 1);
  expect(st.tickets.map(t => t.id)).toEqual(['b']);
});

test('a session-named queue works like the others', () => {
  expect(held(grant(j(j(empty(), 'my-thing', 'a', 1), 'my-thing', 'b', 2), 3))).toEqual(['a']);
});

test('moving up swaps with the waiter ahead; a holder cannot be moved', () => {
  let st = grant(j(j(j(empty(), 'live', 'a', 1), 'live', 'b', 2), 'live', 'c', 3), 4);
  st = moveUp(st, 'c');
  expect(place(st, 'c')).toBe(1);
  expect(place(st, 'b')).toBe(2);
  expect(moveUp(st, 'a')).toBe(st);
});

test('a lead may move only its own team; the owner may move anyone (owner 10 Dec)', () => {
  const sessions = [{ id: 'L', lead: true, group: 'G' }, { id: 'W', lead: false, group: 'G' }, { id: 'X', lead: false, group: 'H' }];
  let st = j(j(empty(), 'live', 'w', 1, { sessionId: 'W' }), 'live', 'x', 2, { sessionId: 'X' });
  expect(canMove(st, 'w', 'L', sessions)).toBe(true);
  expect(canMove(st, 'x', 'L', sessions)).toBe(false);
  expect(canMove(st, 'x', 'W', sessions)).toBe(false);
  expect(canMove(st, 'x', 'owner', sessions)).toBe(true);
});

test('the view lists busy and paused queues, with place, ETA from estimates, and long holds flagged', async () => {
  const { view } = await import('../../src/main/queues');
  let st = j(j(empty(), 'live', 'a', 0, { estMs: 600_000, label: 'signup batch' }), 'live', 'b', 1, { estMs: 300_000 });
  st = grant({ ...st, paused: ['flip'] }, 0);
  const v = view(st, 60_000);
  expect(v.map(q => q.name)).toEqual(['flip', 'live']);
  const live = v.find(q => q.name === 'live')!;
  expect(live.holders[0]).toMatchObject({ id: 'a', label: 'signup batch', long: false });
  expect(live.waiting[0]).toMatchObject({ id: 'b', place: 1, etaMs: 540_000 });
  expect(view(st, 60_000 + 900_000).find(q => q.name === 'live')!.holders[0].long).toBe(true);
});

test('two joins in the same millisecond still have an order that moving up can swap', () => {
  const st = j(j(j(empty(), 'live', 'a', 5), 'live', 'b', 5), 'live', 'c', 5);
  expect(place(moveUp(st, 'c'), 'c')).toBe(2);
});
