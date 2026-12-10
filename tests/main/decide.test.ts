// `decide` end to end: the real script against a temp store.
import { test, expect, beforeEach } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const DECIDE = join(__dirname, '../../bin/decide.cjs');
let root = '', names = '';
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'decide-')); names = join(root, 'names.json'); });

const run = (args: string[], sid = 'sess-A', cwd?: string, stdin?: string) => new Promise<{ code: number; out: string; err: string }>(res => {
  const p = execFile('node', [DECIDE, ...args], {
    cwd, timeout: 20_000,
    env: { ...process.env, DECIDE_DIR: join(root, 'store'), DECIDE_NAMES: names, CLAUDE_CODE_SESSION_ID: sid },
  }, (e: any, out, err) => res({ code: e ? e.code ?? 1 : 0, out: String(out), err: String(err) }));
  if (stdin !== undefined) p.stdin?.end(stdin);
});
const files = (sub: string) => { try { return readdirSync(join(root, 'store', sub)).filter(f => f.endsWith('.json')); } catch { return []; } };
const read = (sub: string, f: string) => JSON.parse(readFileSync(join(root, 'store', sub, f), 'utf8'));
const ask = (q = 'Which cadence?', extra: string[] = ['--went-ahead'], sid = 'sess-A') =>
  run(['ask', q, '--rec', 'Daily', '--option', 'Daily (cheap)', '--option', 'Weekly (slow)', '--topic', 'menus', '--lasting', ...extra], sid);
const idOf = (out: string) => /id: (\S+)/.exec(out)![1];

test('owner 10 Dec: ask files a non-blocking question that went ahead', async () => {
  const r = await ask();
  expect(r.code).toBe(0);
  expect(r.out).toContain('Filed. Carry on');
  const [f] = files('open');
  const d = read('open', f);
  expect(d.action).toBe('went-ahead');
  expect(d.lasting).toBe(true);
  expect(d.options).toHaveLength(2);
  expect(d.askers[0].sessionId).toBe('sess-A');
  expect(f).toMatch(/^\d{8}-\d{4}-[0-9a-f]{4}\.json$/);
});

test('owner 10 Dec: blocking questions are refused and pointed at the question box', async () => {
  const r = await ask('x', ['--went-ahead', '--blocking']);
  expect(r.code).toBe(2);
  expect(r.err).toMatch(/question box/);
  expect(files('open')).toHaveLength(0);
});

test('owner 10 Dec: log records a question-box answer as already answered', async () => {
  const r = await run(['log', 'Spend $40 on photo reads?', 'yes, cap 40', '--topic', 'menus', '--rule']);
  expect(r.code).toBe(0);
  const fs = files('answered');
  expect(fs).toHaveLength(1);
  const d = read('answered', fs[0]);
  expect(d.action).toBe('logged');
  expect(d.answer.via).toBe('question-box');
  expect(d.answer.rule).toBe(true);
  expect((await run(['check', 'photo'])).out).toContain('Spend $40');
});

test('owner 10 Dec: ask needs exactly one of --went-ahead, --skipped', async () => {
  expect((await ask('q', [])).code).toBe(2);
  expect((await ask('q', ['--went-ahead', '--skipped'])).code).toBe(2);
  expect(files('open')).toHaveLength(0);
});

test('owner 10 Dec: two asks at once get two files', async () => {
  const [a, b] = await Promise.all([ask('One?'), ask('Two?', ['--skipped'], 'sess-B')]);
  expect(a.code).toBe(0); expect(b.code).toBe(0);
  const fs = files('open');
  expect(fs).toHaveLength(2);
  expect(new Set(fs).size).toBe(2);
  for (const f of fs) expect(read('open', f).id).toBe(f.replace('.json', ''));
});

test('owner 10 Dec: join adds a second asker instead of a duplicate', async () => {
  const id = idOf((await ask()).out);
  expect((await run(['join', id], 'sess-B')).code).toBe(0);
  await run(['join', id], 'sess-B');
  expect(files('open')).toHaveLength(1);
  expect(read('open', `${id}.json`).askers.map((a: any) => a.sessionId)).toEqual(['sess-A', 'sess-B']);
});

test('owner 10 Dec: check finds open and answered questions by words', async () => {
  const id = idOf((await ask('Which cadence for menus?')).out);
  expect((await run(['check', 'CADENCE'])).out).toContain(id);
  await run(['answer', id, 'Daily']);
  const r = await run(['check', 'cadence', 'menus']);
  expect(r.out).toMatch(/answered/);
  expect(r.out).toContain('answer: Daily');
  expect((await run(['check', 'nothing-like-this'])).out).toMatch(/No match/);
});

test('owner 10 Dec: answer moves the file; a second answer exits 4', async () => {
  const id = idOf((await ask()).out);
  expect((await run(['answer', id, 'Weekly', '--delivered', 'sess-A'])).code).toBe(0);
  expect(files('open')).toHaveLength(0);
  const d = read('answered', `${id}.json`);
  expect(d.answer).toMatchObject({ text: 'Weekly', via: 'session', delivered: ['sess-A'], rule: false, undo: false });
  expect((await run(['answer', id, 'Other'])).code).toBe(4);
  expect(read('answered', `${id}.json`).answer.text).toBe('Weekly');
  expect((await run(['answer', 'nope', 'x'])).code).toBe(2);
});

test('owner 10 Dec: list survives a corrupt file and shows names', async () => {
  const id = idOf((await ask()).out);
  writeFileSync(join(root, 'store/open/garbage.json'), '{not json');
  writeFileSync(names, JSON.stringify({ 'sess-A': { name: 'Partners ticks', live: true } }));
  const r = JSON.parse((await run(['list', '--open', '--json'])).out);
  expect(r).toHaveLength(1);
  expect(r[0].id).toBe(id);
  expect(r[0].askedBy).toEqual(['Partners ticks']);
  expect(typeof r[0].ageHours).toBe('number');
  writeFileSync(names, '{}');
  const dir = mkdtempSync(join(tmpdir(), 'repo-'));
  const r2 = await run(['ask', 'In a folder?', '--rec', 'yes', '--skipped'], 'sess-Z', dir);
  const r3 = JSON.parse((await run(['list', '--open', '--json'])).out).find((d: any) => d.id === idOf(r2.out));
  expect(r3.askedBy[0]).toBe(dir.split('/').pop());
});

test('owner 10 Dec: rules-pending lists answered rules not yet in the rulebook', async () => {
  const a = idOf((await ask('Rule A?')).out), b = idOf((await ask('Rule B?')).out);
  await run(['answer', a, 'yes', '--rule']);
  await run(['answer', b, 'yes', '--rule', '--rule-added']);
  const r = JSON.parse((await run(['list', '--rules-pending', '--json'])).out);
  expect(r.map((d: any) => d.id)).toEqual([a]);
  await run(['answer', a, '--rule-added']);
  expect(JSON.parse((await run(['list', '--rules-pending', '--json'])).out)).toEqual([]);
});

const hook = (sid: string, ev: string) => run(['deliver'], 'other-env-id', undefined, JSON.stringify({ session_id: sid, hook_event_name: ev }));
const fromApp = (id: string, answer: object) => {
  // What the app writes: the item moves to answered/ with the answer on it.
  const d = JSON.parse(readFileSync(join(root, 'store/open', `${id}.json`), 'utf8'));
  mkdirSync(join(root, 'store/answered'), { recursive: true });
  writeFileSync(join(root, 'store/answered', `${id}.json`), JSON.stringify({ ...d, answer: { text: 'Weekly', at: Date.now(), via: 'app', rule: false, ruleAdded: false, undo: false, delivered: [], ...answer } }));
  unlinkSync(join(root, 'store/open', `${id}.json`));
};

test('owner 10 Dec: deliver hands an answer to the session that asked, once', async () => {
  const id = idOf((await ask('Which cadence for menus?')).out);
  fromApp(id, {});
  const r = await hook('sess-A', 'PostToolUse');
  expect(r.code).toBe(0);
  const out = JSON.parse(r.out);
  expect(out.hookSpecificOutput.hookEventName).toBe('PostToolUse');
  expect(out.hookSpecificOutput.additionalContext).toContain('Which cadence for menus?');
  expect(out.hookSpecificOutput.additionalContext).toContain('Weekly');
  expect(out.hookSpecificOutput.additionalContext).toContain(id);
  expect(read('answered', `${id}.json`).answer.delivered).toEqual(['sess-A']);
  expect((await hook('sess-A', 'PostToolUse')).out).toBe('');
});

test('owner 10 Dec: a Stop with an undelivered answer keeps the session going', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  const out = JSON.parse((await hook('sess-A', 'Stop')).out);
  expect(out.decision).toBe('block');
  expect(out.reason).toContain('Weekly');
  expect((await hook('sess-A', 'Stop')).out).toBe(''); // no loop
});

test('owner 10 Dec: an undo answer says to undo', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, { undo: true, text: 'Ticked card' });
  const t = JSON.parse((await hook('sess-A', 'PostToolUse')).out).hookSpecificOutput.additionalContext;
  expect(t).toContain('undo what you did');
  expect(t).toContain('Ticked card');
});

test('owner 10 Dec: a rule answer says to add it to the rulebook', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, { rule: true });
  const t = JSON.parse((await hook('sess-A', 'Stop')).out).reason;
  expect(t).toContain('product-rules.md');
  expect(t).toContain(`decide answer ${id} --rule-added`);
});

test('owner 10 Dec: deliver is silent for other sessions, no pile or bad input', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  for (const r of [await hook('sess-B', 'Stop'), await hook('sess-A', 'UserPromptSubmit'), await run(['deliver'], 'x', undefined, 'not json'), await run(['deliver'], 'x', undefined, '')]) {
    expect(r.code).toBe(0);
    expect(r.out).toBe('');
  }
  expect(read('answered', `${id}.json`).answer.delivered).toEqual([]);
  root = mkdtempSync(join(tmpdir(), 'decide-empty-'));
  const r = await hook('sess-A', 'Stop');
  expect([r.code, r.out]).toEqual([0, '']);
});

test('owner 10 Dec: an answer the Decisions session already delivered is not sent again', async () => {
  const id = idOf((await ask()).out);
  await run(['answer', id, 'Weekly', '--delivered', 'sess-A']);
  expect((await hook('sess-A', 'Stop')).out).toBe('');
});

test('owner 10 Dec: a question-box log is never delivered back', async () => {
  await run(['log', 'Spend?', 'yes'], 'sess-A');
  expect((await hook('sess-A', 'Stop')).out).toBe('');
});
