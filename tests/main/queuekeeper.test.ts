import { test, expect, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import { QueueKeeper, queueRoutes } from '../../src/main/queueKeeper';
import { claudeOf } from '../../src/main/lock';

let srv: Server | null = null;
afterEach(() => new Promise<void>(r => (srv ? srv.close(() => r()) : r())));

const mkKeeper = (over: Partial<ConstructorParameters<typeof QueueKeeper>[0]> = {}) => {
  let n = 0, t = 1000;
  const dead = new Set<number>();
  const k = new QueueKeeper({ now: () => t, alive: p => !dead.has(p), who: async pid => ({ sessionId: `s${pid}`, claudePid: pid + 1000 }), external: async () => [], sessions: () => [], newId: () => `q${++n}`, ...over });
  return { k, dead, tick: (ms: number) => { t += ms; } };
};

test('join returns a place; the first in line gets the turn at once; run watches dq, join watches the session', async () => {
  const { k } = mkKeeper();
  expect(await k.join({ queue: 'live', label: 'batch', pid: 5, mode: 'run' })).toMatchObject({ id: 'q1', place: 0, watchPid: 5 });
  expect(await k.join({ queue: 'live', label: 'next', pid: 6, mode: 'join' })).toMatchObject({ id: 'q2', place: 1, watchPid: 1006 });
});

test('wait resolves the moment the turn comes, and ends with gone when the ticket was dropped', async () => {
  const { k, dead } = mkKeeper();
  await k.join({ queue: 'tests', label: 'a', pid: 5, mode: 'run' });
  await k.join({ queue: 'tests', label: 'b', pid: 6, mode: 'run' });
  const w = k.wait('q2', 5000);
  k.done('q1'); await k.tick();
  expect(await w).toMatchObject({ granted: true, place: 0 });
  dead.add(6); await k.tick();
  expect(await k.wait('q2', 10)).toMatchObject({ gone: true });
});

test('a lead moves its own worker up; another session cannot (owner 10 Dec)', async () => {
  const { k } = mkKeeper({ sessions: () => [{ id: 's1', lead: true, group: 'G' }, { id: 's3', lead: false, group: 'G' }, { id: 's2', lead: false, group: 'H' }] });
  await k.join({ queue: 'live', label: 'held', pid: 9, mode: 'run' });
  await k.join({ queue: 'live', label: 'h', pid: 2, mode: 'run' });
  await k.join({ queue: 'live', label: 'w', pid: 3, mode: 'run' });
  expect(await k.move('q3', { pid: 2 })).toBe(false);
  expect(await k.move('q3', { pid: 1 })).toBe(true);
  expect(k.views()[0].waiting.map(w => w.label)).toEqual(['w', 'h']);
});

test('bad queue names are refused', async () => {
  const { k } = mkKeeper();
  await expect(k.join({ queue: '../x', label: 'a', pid: 1, mode: 'run' })).rejects.toThrow(/queue name/);
});

test('routes: need the token, refuse browsers, and join/status/done work over http', async () => {
  const { k } = mkKeeper();
  const handle = queueRoutes(k, 'tok');
  srv = createServer((req, res) => { if (!handle(req, res)) res.writeHead(404).end(); });
  await new Promise<void>(r => srv!.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const post = (p: string, b: unknown, h: Record<string, string> = { 'x-dash-queue': 'tok' }) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
  expect((await post('/q/join', { queue: 'live', label: 'a', pid: 7, mode: 'run' }, {})).status).toBe(403);
  expect((await post('/q/join', { queue: 'live', label: 'a', pid: 7, mode: 'run' }, { 'x-dash-queue': 'tok', origin: 'https://evil.example' })).status).toBe(403);
  const j = await (await post('/q/join', { queue: 'live', label: 'a', pid: 7, mode: 'run' })).json();
  expect(j).toMatchObject({ id: 'q1', place: 0 });
  const st = await (await fetch(base + '/q/status', { headers: { 'x-dash-queue': 'tok' } })).json();
  expect(st.queues[0]).toMatchObject({ name: 'live' });
  expect((await post('/q/done', { id: 'q1' })).status).toBe(200);
  expect(k.views()).toEqual([]);
  expect((await fetch(base + '/hook', { method: 'POST' })).status).toBe(404);
});

test('claudeOf walks up from a process to the claude session that started it', () => {
  const procs = [{ pid: 10, ppid: 1, secs: 0, cmd: 'claude' }, { pid: 20, ppid: 10, secs: 0, cmd: 'bash' }, { pid: 30, ppid: 20, secs: 0, cmd: 'node dq' }];
  expect(claudeOf(procs, new Map([[10, 'S']]), 30)).toEqual({ sessionId: 'S', claudePid: 10 });
  expect(claudeOf(procs, new Map(), 30)).toEqual({ sessionId: null, claudePid: null });
});
