import { test, expect, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../../src/main/store';
import { blank } from '../../src/main/state';
import { AwayEngine } from '../../src/main/awayEngine';
import type { BoardSnapshot, Session } from '../../src/shared/types';

const AT = 50_000_000;
const mk = (id: string, x: Partial<Session> = {}): Session => ({ ...blank(id, 0), name: id, owned: true, tmuxName: `t-${id}`, turnActive: false, state: 'idle', lastEventAt: AT, ...x });
const snap = (sessions: Session[], sevenDay: number | null = 20): BoardSnapshot => ({ sessions, limits: { fiveHour: null, sevenDay }, at: AT });

function setup(sessions: Session[], ok = true) {
  const store = new Store(mkdtempSync(join(tmpdir(), 'away-')));
  const act = vi.fn(async () => (ok ? { ok: true as const } : { ok: false as const, reason: 'busy' }));
  const keepAwake = { start: vi.fn(), stop: vi.fn() };
  const onChange = vi.fn();
  let cur = snap(sessions);
  const e = new AwayEngine({ store, act, snapshot: () => cur, now: () => AT, keepAwake, limitReset: () => false, onChange });
  return { e, store, act, keepAwake, onChange, set: (s: BoardSnapshot) => { cur = s; } };
}

const stalled = mk('A', { promised: true, state: 'stall', lastEventAt: AT - 700_000 });

test('start remembers the board and the week, keeps the Mac awake, and tells the window', () => {
  const { e, store, keepAwake, onChange } = setup([mk('A', { state: 'work' })]);
  const s = e.start('sleep');
  expect(s).toMatchObject({ kind: 'sleep', since: AT, week: 20, sent: [] });
  expect(s.start.A.state).toBe('work');
  expect(store.get().away).toEqual(s);
  expect(keepAwake.start).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenLastCalledWith(s);
});

test('while away, a rule sends its exact words and the send is logged', async () => {
  const { e, act, store } = setup([stalled]);
  e.start('out');
  await e.onSnapshot(snap([stalled]));
  expect(act).toHaveBeenCalledWith({ type: 'answer', id: 'A', text: 'Carry on.' });
  expect(store.get().away!.sent).toEqual([{ at: AT, id: 'A', name: 'A', words: 'Carry on.', rule: 'promise' }]);
});

test('a refused send is not logged or counted', async () => {
  const { e, store } = setup([stalled], false);
  e.start('out');
  await e.onSnapshot(snap([stalled]));
  expect(store.get().away!.sent).toEqual([]);
});

test('a wake is remembered so the same finish does not wake twice', async () => {
  const a = mk('A', { state: 'wait', waitsOn: 'X' });
  const { e, store, act } = setup([a, mk('X', { state: 'work', turnActive: true })]);
  e.start('out');
  await e.onSnapshot(snap([a, mk('X', { state: 'work', turnActive: true })]));
  await e.onSnapshot(snap([a, mk('X', { state: 'idle' })]));
  expect(act).toHaveBeenCalledWith({ type: 'answer', id: 'A', text: 'X has finished. Carry on with your plan.' });
  expect(store.get().away!.woke).toEqual({ A: ['X'] });
});

test('not away: nothing is sent', async () => {
  const { e, act } = setup([stalled]);
  await e.onSnapshot(snap([stalled]));
  expect(act).not.toHaveBeenCalled();
});

test("I'm back stops keeping the Mac awake, clears the state and returns the report", () => {
  const { e, store, keepAwake, onChange } = setup([mk('A')]);
  e.start('sleep');
  const r = e.back();
  expect(r).toMatchObject({ kind: 'sleep', since: AT, until: AT, week: { from: 20, to: 20 } });
  expect(store.get().away).toBeNull();
  expect(keepAwake.stop).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenLastCalledWith(null);
  expect(e.state()).toBeNull();
});

test('after a restart while away, resume keeps the Mac awake again and the log carries on', async () => {
  const first = setup([stalled]);
  first.e.start('out');
  const keepAwake = { start: vi.fn(), stop: vi.fn() };
  const e2 = new AwayEngine({ store: new Store(first.store.dir), act: first.act, snapshot: () => snap([stalled]), now: () => AT, keepAwake, limitReset: () => false });
  e2.resume();
  expect(keepAwake.start).toHaveBeenCalledTimes(1);
  expect(e2.state()!.kind).toBe('out');
});

test("I'm back marks every card as looked at, so the strips start fresh after the report", () => {
  const store = new Store(mkdtempSync(join(tmpdir(), 'away-')));
  const onBack = vi.fn();
  const e = new AwayEngine({ store, act: vi.fn(), snapshot: () => snap([]), now: () => AT, keepAwake: { start() {}, stop() {} }, limitReset: () => false, onBack });
  e.start('out'); e.back();
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('reads the screen before every send: a prompt the board has not flagged yet is never typed into (review, 8 Dec)', async () => {
  const store = new Store(mkdtempSync(join(tmpdir(), 'away-')));
  const act = vi.fn(async () => ({ ok: true as const }));
  const promptOnScreen = vi.fn(async (id: string) => id === 'A');
  const e = new AwayEngine({ store, act, snapshot: () => snap([stalled]), now: () => AT, keepAwake: { start() {}, stop() {} }, limitReset: () => false, promptOnScreen });
  e.start('out');
  await e.onSnapshot(snap([stalled]));
  expect(promptOnScreen).toHaveBeenCalledWith('A');
  expect(act).not.toHaveBeenCalled();
  expect(store.get().away!.sent).toEqual([]);
});
