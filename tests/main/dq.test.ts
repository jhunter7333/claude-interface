// `dq` end to end: a real keeper on a free port, the real script, a temp heavy.lock.
import { test, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { QueueKeeper, queueRoutes } from '../../src/main/queueKeeper';

const DQ = join(__dirname, '../../bin/dq.cjs');
const dir = mkdtempSync(join(tmpdir(), 'dq-'));
const LOCK = join(dir, 'heavy.lock'), ACCESS = join(dir, 'access.json'), OFFLINE = join(dir, 'offline.json');
let srv: Server, k: QueueKeeper, n = 0;
const env = (access = ACCESS) => ({ ...process.env, DQ_ACCESS: access, DQ_HEAVY_LOCK: LOCK, LOCKP: LOCK });
const dq = (args: string[], access = ACCESS) => new Promise<{ code: number; out: string; err: string }>(res =>
  execFile('node', [DQ, ...args], { env: env(access), timeout: 20_000 }, (e: any, out, err) => res({ code: e ? e.code ?? 1 : 0, out: String(out), err: String(err) })));

beforeAll(async () => {
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  k = new QueueKeeper({ now: () => Date.now(), alive, who: async () => ({ sessionId: null, claudePid: null }), external: async () => [], sessions: () => [], newId: () => `t${++n}` });
  const routes = queueRoutes(k, 'tok');
  srv = createServer((req, res) => { if (!routes(req, res)) res.writeHead(404).end(); });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()));
  writeFileSync(ACCESS, JSON.stringify({ port: (srv.address() as any).port, token: 'tok' }));
  writeFileSync(OFFLINE, JSON.stringify({ port: 1, token: 'tok' }));
});
afterAll(() => new Promise<void>(r => srv.close(() => r())));

test('run tests: takes the heavy lock as dq while the command runs, then gives both back', async () => {
  const r = await dq(['run', 'tests', '--', 'node', '-e', "const o=require('fs').readFileSync(process.env.LOCKP+'/owner','utf8'); if(!o.startsWith('dq ')) process.exit(9)"]);
  expect(r.code).toBe(0);
  expect(existsSync(LOCK)).toBe(false);
  expect(k.views()).toEqual([]);
});

test('the command exit code comes back through dq', async () => {
  expect((await dq(['run', 'live', '--', 'node', '-e', 'process.exit(4)'])).code).toBe(4);
});

test('two runs on one queue take turns', async () => {
  const log = join(dir, 'order.log');
  const step = (tag: string) => `const f=require('fs');f.appendFileSync('${log}','${tag}+\\n');setTimeout(()=>f.appendFileSync('${log}','${tag}-\\n'),600)`;
  const a = dq(['run', 'live', '--', 'node', '-e', step('a')]);
  await new Promise(r => setTimeout(r, 250));
  const b = dq(['run', 'live', '--', 'node', '-e', step('b')]);
  await Promise.all([a, b]);
  expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual(['a+', 'a-', 'b+', 'b-']);
});

test('a command that takes the heavy lock itself (composer test) is not given it by dq', async () => {
  const r = await dq(['run', 'tests', '--', 'bash', '-c', '[ ! -d "$LOCKP" ]', 'x', 'composer', 'test']);
  expect(r.code).toBe(0);
});

test('join waits for the turn and returns; done by queue name lets go', async () => {
  const j = await dq(['join', 'deploy', 'push to development']);
  expect(j.code).toBe(0);
  expect(j.out).toMatch(/your turn for deploy/i);
  expect(k.views()[0].holders[0].label).toBe('push to development');
  expect((await dq(['done', 'deploy'])).code).toBe(0);
  expect(k.views()).toEqual([]);
});

test('status --json lists the queues', async () => {
  const p = spawn('node', [DQ, 'join', 'pg', 'held'], { env: env() });
  await new Promise(r => p.on('exit', r));
  const s = await dq(['status', '--json']);
  expect(JSON.parse(s.out).queues[0]).toMatchObject({ name: 'pg' });
  await dq(['done', 'pg']);
});

test('offline: tests fall back to the heavy lock alone; other queues stop with code 3', async () => {
  expect((await dq(['run', 'tests', '--', 'true'], OFFLINE)).code).toBe(0);
  const j = await dq(['join', 'live'], OFFLINE);
  expect(j.code).toBe(3);
  expect(j.err).toMatch(/not running/);
});
