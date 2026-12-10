import { test, expect, afterEach } from 'vitest';
import { phoneStatus } from '../../src/main/phone/status';
import { Phones, type PhoneData } from '../../src/main/phone/devices';
import { startPhoneServer, phoneDecisionOp } from '../../src/main/phone/server';
import { answerDecision, readDecisions } from '../../src/main/decisions';
import { page, widget } from '../../src/main/phone/page';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pushAll } from '../../src/main/phone/push';
import type { Session } from '../../src/shared/types';
import { P2 } from '../renderer/p2';

const mk = (id: string, x: Partial<Session> = {}): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/secret/path', group: null, lead: false, owned: true, tmuxName: `t-${id}`, state: 'work', askKind: null, since: 0, status: 'Editing files', phase: null,
  questions: [], waitsOn: null, branch: 'b', diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: 'transcript text', ended: false, ...P2, ...x,
});
const board = (sessions: Session[]) => ({ sessions, limits: { fiveHour: 12, sevenDay: 36 }, at: 0, forecast: { runsOutAt: 5_000, resetsAt: 9_000, lasts: false } });

test('Phone status (10 Dec): exactly the agreed fields, open sessions only, needs you first', () => {
  const st = phoneStatus(board([
    mk('A', { progress: { done: 2, total: 5, label: 'x', source: 'tasks', since: 0 } }),
    mk('B', { state: 'ask', askKind: 'question', questions: [{ text: 'Which wording, 1 or 2?', choices: [] }] }),
    mk('C', { closedAt: 1 }),
  ]), 1_000);
  expect(Object.keys(st).sort()).toEqual(['at', 'decisions', 'sessions', 'usage']);
  expect(Object.keys(st.usage).sort()).toEqual(['fiveHourPct', 'resetsAt', 'runsOutAt', 'weekPct']);
  expect(st.usage).toEqual({ weekPct: 36, fiveHourPct: 12, runsOutAt: 5_000, resetsAt: 9_000 });
  expect(st.sessions.map(s => s.id)).toEqual(['B', 'A']);
  for (const s of st.sessions) expect(Object.keys(s).sort()).toEqual(['card', 'id', 'line', 'name', 'needsYou', 'progress', 'since', 'state']);
  expect(st.sessions[0]).toMatchObject({ id: 'B', name: 'B', state: 'Asks', line: 'Which wording, 1 or 2?', needsYou: true, progress: null, since: 0 });
  expect(st.sessions[1]).toMatchObject({ state: 'Working', needsYou: false, progress: { done: 2, total: 5 } });
  expect(JSON.stringify(st)).not.toMatch(/secret|transcript/);
});

test('Phone app (10 Dec): each session carries its board card, read-only, with no folder paths', () => {
  const fin = mk('F', { state: 'idle', turnActive: false, pushed: true, model: 'claude-opus-5-5', lastTest: { passed: 6, failed: 0 },
    summary: { about: 'Phone alerts', now: 'All done.', headline: '', done: [], next: '', needs: '', at: 1, source: 'haiku', finished: { did: ['Built it'], left: ['Reopen the page'], later: [{ t: 'Icon', where: '/secret/path/x.ts' }] } } });
  const ask = mk('Q', { state: 'ask', askKind: 'prompt', choice: { at: 1, questions: [{ question: 'Which?', header: 'h', multi: false, options: [{ label: 'One', description: 'first' }, { label: 'Two', description: 'second' }] }] } });
  const st = phoneStatus(board([fin, ask]), 1_000);
  const f = st.sessions.find(s => s.id === 'F')!.card!, q = st.sessions.find(s => s.id === 'Q')!.card!;
  expect(f).toMatchObject({ badge: 'Finished', tone: 'fin', about: 'Phone alerts', now: 'All done.', sub: 'Solo · p' });
  expect(f.chips).toEqual([{ c: 'g', t: 'Safe to close' }]);
  expect(f.forYou).toMatchObject({ title: 'Left for you', items: ['Reopen the page'] });
  expect(f.pair).toEqual({ left: { title: 'What it did', items: ['Built it'] }, right: { title: 'Noted for later', items: ['Icon'] } });
  expect(f.details).toContainEqual(['model', 'Opus 5.5', undefined]);
  expect(q.forYou).toMatchObject({ title: 'Question for you', note: 'Answer on the Mac', questions: [{ q: 'Which?', options: [{ label: 'One', description: 'first' }, { label: 'Two', description: 'second' }] }] });
  expect(JSON.stringify(st)).not.toMatch(/secret|transcript/);
});

const mem = () => { let d: PhoneData = { devices: [] }; return { get: () => d, set: (f: (d: PhoneData) => void) => { f(d); } }; };

test('Phone pairing (10 Dec): a code works once and expires after 10 minutes; tokens are not stored as given', () => {
  let t = 0;
  const p = new Phones(mem(), () => t);
  const code = p.newCode();
  expect(code).toMatch(/^\d{6}$/);
  const token = p.pair(code, 'iPhone')!;
  expect(token.length).toBeGreaterThan(30);
  expect(p.check(token)?.name).toBe('iPhone');
  expect(JSON.stringify(p.list())).not.toContain(token);
  expect(p.pair(code, 'again')).toBeNull();
  const c2 = p.newCode(); t = 10 * 60_000 + 1;
  expect(p.pair(c2, 'late')).toBeNull();
});

test('Phone pairing (10 Dec): five wrong tries end the code', () => {
  const p = new Phones(mem());
  const code = p.newCode();
  for (let i = 0; i < 5; i++) expect(p.pair('000000' === code ? '111111' : '000000', 'x')).toBeNull();
  expect(p.pair(code, 'x')).toBeNull();
});

let close: (() => Promise<void>) | null = null;
afterEach(async () => { await close?.(); close = null; });
const serve = async (p: Phones) => {
  const s = await startPhoneServer({ port: 0, phones: p, status: () => phoneStatus(board([mk('A')]), 0), publicKey: 'PUB' });
  close = s.close;
  return (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${s.port}${path}`, init);
};

test('Phone server (10 Dec): status needs a paired device\'s token; wrong methods and other origins are refused', async () => {
  const p = new Phones(mem());
  const token = p.pair(p.newCode(), 'iPhone')!;
  const go = await serve(p);
  expect((await go('/status')).status).toBe(401);
  expect((await go('/status', { headers: { 'x-dash-token': 'nope' } })).status).toBe(401);
  const ok = await go('/status', { headers: { 'x-dash-token': token } });
  expect(ok.status).toBe(200);
  expect((await ok.json()).sessions[0].id).toBe('A');
  expect((await go('/status', { method: 'POST', headers: { 'x-dash-token': token } })).status).toBe(405);
  expect((await go('/status', { headers: { 'x-dash-token': token, origin: 'https://evil.example' } })).status).toBe(403);
  expect((await go('/nothing')).status).toBe(404);
  expect((await go('/')).status).toBe(200); // the page itself carries no data
  // The page knows its build and reloads when the Mac serves another (owner 10 Dec).
  const ver = await (await go('/version')).text();
  expect(ver).toMatch(/^[0-9a-f]{12}$/);
  expect(await (await go('/')).text()).toContain(`VER = '${ver}'`);
  p.remove(p.list()[0].id);
  expect((await go('/status', { headers: { 'x-dash-token': token } })).status).toBe(401);
});

test('Phone server (10 Dec): pairing and saving the push address', async () => {
  const p = new Phones(mem());
  const code = p.newCode();
  const go = await serve(p);
  const r = await go('/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'iPhone' }) });
  const { token } = await r.json();
  const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'k', auth: 'a' } };
  expect((await go('/subscribe', { method: 'POST', body: JSON.stringify(sub) })).status).toBe(401);
  expect((await go('/subscribe', { method: 'POST', headers: { 'x-dash-token': token }, body: JSON.stringify(sub) })).status).toBe(204);
  expect(p.list()[0].push).toBe(true);
});

test('Phone push (10 Dec): goes to every paired phone; a gone address is dropped', async () => {
  const p = new Phones(mem());
  const a = p.pair(p.newCode(), 'A')!, b = p.pair(p.newCode(), 'B')!;
  p.subscribe(a, { endpoint: 'https://x/a', keys: { p256dh: 'k', auth: 'a' } });
  p.subscribe(b, { endpoint: 'https://x/b', keys: { p256dh: 'k', auth: 'a' } });
  const sent: string[] = [];
  await pushAll(p, { id: 'S', kind: 'turn', title: 'DOOR2', body: 'Your turn', quiet: false }, async (sub, payload) => {
    sent.push(`${sub.endpoint} ${payload}`);
    if (sub.endpoint.endsWith('/b')) throw Object.assign(new Error('gone'), { statusCode: 410 });
  });
  expect(sent).toEqual([`https://x/a {"id":"S","title":"DOOR2","body":"Your turn"}`, `https://x/b {"id":"S","title":"DOOR2","body":"Your turn"}`]);
  expect(p.list().map(d => d.push)).toEqual([true, false]);
});

test('Phone to do (10 Dec): needs a paired token; only to-do changes are accepted, checked field by field', async () => {
  const p = new Phones(mem());
  const token = p.pair(p.newCode(), 'iPhone')!;
  const ops: unknown[] = []; let notes = 'old';
  const s = await startPhoneServer({ port: 0, phones: p, status: () => phoneStatus(board([mk('A')]), 0), publicKey: 'PUB',
    todo: { get: () => ({ todos: [{ id: 'a1', text: 'Ship it', list: 'today', at: 1 }], notes }), op: o => { ops.push(o); }, notes: t => { notes = t; } } });
  close = s.close;
  const go = (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${s.port}${path}`, init);
  const post = (path: string, body: unknown, tok: string | null = token) => go(path, { method: 'POST', headers: tok ? { 'x-dash-token': tok } : {}, body: JSON.stringify(body) });
  expect((await go('/todo')).status).toBe(401);
  const got = await (await go('/todo', { headers: { 'x-dash-token': token } })).json();
  expect(got).toEqual({ todos: [{ id: 'a1', text: 'Ship it', list: 'today', at: 1 }], notes: 'old' });
  expect((await post('/todo', { op: 'add', text: 'x' }, null)).status).toBe(401);
  expect((await post('/todo', { op: 'add', text: '  New idea\n- one ', list: 'today' })).status).toBe(200);
  expect((await post('/todo', { op: 'remove', id: 'a1' })).status).toBe(200);
  expect((await post('/todo', { op: 'move', id: 'a1', list: 'inbox', index: 2 })).status).toBe(200);
  expect((await post('/todo', { op: 'restore', todo: { id: 'a1', text: 'Ship it', list: 'today', at: 1, evil: 1 }, index: 0 })).status).toBe(200);
  expect(ops).toEqual([{ op: 'add', text: 'New idea\n- one', list: 'today' }, { op: 'remove', id: 'a1' }, { op: 'move', id: 'a1', list: 'inbox', index: 2 },
    { op: 'restore', todo: { id: 'a1', text: 'Ship it', list: 'today', at: 1 }, index: 0 }]);
  // Anything else is refused and changes nothing.
  for (const bad of [{ op: 'tick', id: 'a1', done: true }, { op: 'sent', id: 'a1', name: 'x' }, { op: 'add', text: '' }, { op: 'add', text: 'x'.repeat(2001) },
    { op: 'move', id: 'a1', list: 'done' }, { op: 'remove', id: '../../x' }, { op: 'edit', id: 'a1', text: 5 }, null, 'add'])
    expect((await post('/todo', bad)).status).toBe(400);
  expect(ops).toHaveLength(4);
  expect((await post('/notes', { text: 'new notes' })).status).toBe(204);
  expect(notes).toBe('new notes');
  expect((await post('/notes', { text: 7 })).status).toBe(400);
  expect((await go('/todo', { method: 'PUT', headers: { 'x-dash-token': token } })).status).toBe(405);
});

const dec = (id: string) => ({ id, askedAt: 1_000, topic: 'menus', question: 'Daily or weekly?', recommend: 'Daily', options: ['Daily (cheap)', 'Weekly'], lasting: true, action: 'skipped',
  askers: [{ sessionId: 's1', cwd: '/Users/secret/Code/Milkcrate', branch: 'main', at: 1 }] });

test('owner 10 Dec: phone status carries the decisions list without paths', () => {
  const root = mkdtempSync(join(tmpdir(), 'phdec-'));
  mkdirSync(join(root, 'open'));
  writeFileSync(join(root, 'open', 'x.json'), JSON.stringify(dec('20261210-1420-ab12')));
  const decisions = readDecisions(root, { s1: { name: 'Partners ticks', live: true } }, 2_000);
  const st = phoneStatus({ ...board([mk('A')]), decisions }, 2_000);
  expect(st.decisions.open).toBe(1);
  expect(st.decisions.items[0]).toMatchObject({ question: 'Daily or weekly?', askedBy: ['Partners ticks'] });
  expect(JSON.stringify(st)).not.toMatch(/\/Users\//);
  expect(phoneStatus(board([mk('A')]), 0).decisions).toMatchObject({ open: 0, stale: 0, items: [] });
});

test('owner 10 Dec: the phone may only send a well-formed answer', () => {
  const id = '20261210-1420-ab12';
  expect(phoneDecisionOp({ id, text: ' yes ', rule: true })).toEqual({ id, text: 'yes', rule: true, undo: false });
  expect(phoneDecisionOp({ id, text: 'x', undo: true, evil: 1, via: 'session' })).toEqual({ id, text: 'x', rule: false, undo: true });
  for (const bad of [{ id: '../x', text: 'y' }, { id: 'a', text: 'y' }, { id, text: '' }, { id, text: '  ' }, { id, text: 'x'.repeat(2001) }, { id }, null, 'yes'])
    expect(phoneDecisionOp(bad)).toBeNull();
});

test('owner 10 Dec: an answered decision from the phone is refused the second time', async () => {
  const root = mkdtempSync(join(tmpdir(), 'phdec-'));
  mkdirSync(join(root, 'open'));
  const id = '20261210-1420-ab12';
  writeFileSync(join(root, 'open', `${id}.json`), JSON.stringify(dec(id)));
  const p = new Phones(mem());
  const token = p.pair(p.newCode(), 'iPhone')!;
  const s = await startPhoneServer({ port: 0, phones: p, status: () => phoneStatus(board([mk('A')]), 0), publicKey: 'PUB',
    decisions: { answer: op => answerDecision(root, op.id, { ...op, via: 'phone' }, 5_000) } });
  close = s.close;
  const post = (body: unknown, tok: string | null = token) => fetch(`http://127.0.0.1:${s.port}/decision`, { method: 'POST', headers: tok ? { 'x-dash-token': tok } : {}, body: JSON.stringify(body) });
  expect((await post({ id, text: 'Daily' }, null)).status).toBe(401);
  expect((await post({ id: 'bad', text: 'Daily' })).status).toBe(400);
  expect((await post({ id, text: 'Daily', rule: true })).status).toBe(200);
  expect((await post({ id, text: 'Weekly' })).status).toBe(409);
  const done = JSON.parse((await import('node:fs')).readFileSync(join(root, 'answered', `${id}.json`), 'utf8'));
  expect(done.answer).toMatchObject({ text: 'Daily', via: 'phone', rule: true });
  expect((await fetch(`http://127.0.0.1:${s.port}/decision`, { headers: { 'x-dash-token': token } })).status).toBe(405);
});

test('owner 10 Dec: the widget and page show decisions', () => {
  expect(widget('x.ts.net')).toMatch(/decisions\.open/);
  expect(page('PUB')).toMatch(/decisions\.open/);
  expect(page('PUB')).toContain('#decisions');
});

test('owner 10 Dec: the phone keeps a separate undo strip for decisions, and says where a session closed', () => {
  const p = page('PUB');
  expect(p).toContain('id="dundo"');
  expect(p).toContain("$('dundob').onclick");
  expect(p).not.toMatch(/\$\('undob'\)\.onclick = \(\) => \{ if \(decPend\)/);
  expect(p).toContain("show('dundo', true)");
  expect(p).toContain('function sessionNote');
  expect(p).toContain('nothing will undo it');
  expect(p).toMatch(/didAt >= 0 && p\.label/);
});

test('owner 10 Dec: the phone Needs you section carries a Decisions row that opens the Decisions tab', () => {
  const p = page('PUB');
  expect(p).toContain('function decisionsRow');
  expect(p).toContain('href="#decisions"><div class="hd"><div class="who"><div class="nm">Decisions');
  expect(p).toContain("late ? ' turn' : ''");
  expect(p).toContain('+ decisionsRow(d)');
});
