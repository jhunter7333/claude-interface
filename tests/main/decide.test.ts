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
  for (const r of [await hook('sess-B', 'Stop'), await hook('sess-A', 'SessionStart'), await run(['deliver'], 'x', undefined, 'not json'), await run(['deliver'], 'x', undefined, '')]) {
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

const hookWith = (extra: object, ev = 'PostToolUse', sid = 'sess-A') => run(['deliver'], 'x', undefined, JSON.stringify({ session_id: sid, hook_event_name: ev, ...extra }));

test('owner 10 Dec: deliver ignores subagent and mod tool calls', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  expect((await hookWith({ agent_id: 'a1' })).out).toBe('');
  expect((await hookWith({ tool_use_id: 'toolu_plugin_abc' })).out).toBe('');
  expect(read('answered', `${id}.json`).answer.delivered).toEqual([]);
  expect((await hookWith({ tool_use_id: 'toolu_01' })).out).toContain('Weekly');
});

test('owner 10 Dec: UserPromptSubmit delivers as additionalContext', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  const o = JSON.parse((await hookWith({}, 'UserPromptSubmit')).out);
  expect(o.hookSpecificOutput.hookEventName).toBe('UserPromptSubmit');
  expect(o.hookSpecificOutput.additionalContext).toContain('Weekly');
});

test('owner 10 Dec: two hooks at once hand the answer over once', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  const rs = await Promise.all([hookWith({}), hookWith({}), hookWith({}, 'UserPromptSubmit'), hookWith({}, 'PostToolUse')]);
  expect(rs.filter(r => r.out.includes('Weekly'))).toHaveLength(1);
  expect(read('answered', `${id}.json`).answer.delivered).toEqual(['sess-A']);
});

test('owner 10 Dec: Stop does not block when the session asks the owner something, or when already continuing', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  expect((await hookWith({ last_assistant_message: 'Done with part one.\n\nShall I push it?' }, 'Stop')).out).toBe('');
  expect((await hookWith({ stop_hook_active: true, last_assistant_message: 'Done.' }, 'Stop')).out).toBe('');
  const tp = join(root, 't.jsonl');
  writeFileSync(tp, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Which one would you like?' }] } }) + '\n');
  expect((await hookWith({ transcript_path: tp }, 'Stop')).out).toBe('');
  expect(read('answered', `${id}.json`).answer.delivered).toEqual([]);
  expect((await hookWith({}, 'UserPromptSubmit')).out).toContain('Weekly');
  const id2 = idOf((await ask('Another?')).out);
  fromApp(id2, {});
  expect(JSON.parse((await hookWith({ last_assistant_message: 'All finished.' }, 'Stop')).out).decision).toBe('block');
});

test('owner 10 Dec: asksOwner here is the same test the board uses', async () => {
  const { asksOwner } = await import('../../src/renderer/status');
  const src = readFileSync(DECIDE, 'utf8');
  const body = /function asksOwner\(text\) \{[\s\S]*?\n\}/.exec(src)![0];
  const mine = new Function(`${body}; return asksOwner;`)() as (t: string) => boolean;
  for (const t of ['Shall I push?', 'All done.', 'Say go when ready.', 'If you want X, say so.', 'Done.\n\nYour call.', '', 'Do you want me to carry on?']) expect(mine(t)).toBe(asksOwner(t));
});

test('owner 10 Dec: the note says what was done and how to undo, and splits first asker from joiners', async () => {
  const id = idOf((await run(['ask', 'Which cadence?', '--rec', 'Daily', '--undo', 'revert commit abc', '--went-ahead', '--lasting'], 'sess-A')).out);
  await run(['join', id], 'sess-B');
  fromApp(id, { undo: true, text: 'Weekly', rule: true });
  const a = JSON.parse((await hookWith({}, 'PostToolUse', 'sess-A')).out).hookSpecificOutput.additionalContext;
  expect(a).toContain('You went ahead with: Daily');
  expect(a).toContain('revert commit abc');
  expect(a).toContain('undo what you did');
  expect(a).toContain('already pushed, promoted, or others built on it, ask the owner in your question box');
  expect(a).toContain('product-rules.md');
  const b = JSON.parse((await hookWith({}, 'PostToolUse', 'sess-B')).out).hookSpecificOutput.additionalContext;
  expect(b).toContain('Answer: Weekly');
  expect(b).not.toContain('undo what you did');
  expect(b).not.toContain('product-rules.md');
});

test('owner 10 Dec: deliver only scans the last 14 days', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  const old = '20200101-0900-abcd';
  const d = read('answered', `${id}.json`);
  writeFileSync(join(root, 'store/answered', `${old}.json`), JSON.stringify({ ...d, id: old, question: 'Ancient?' }));
  const o = (await hookWith({})).out;
  expect(o).toContain(id);
  expect(o).not.toContain('Ancient');
});

test('owner 10 Dec: ask adds --rec as the first option when no option matches it', async () => {
  const r = await run(['ask', 'Q?', '--rec', 'Hourly', '--option', 'Daily (cheap)', '--option', 'Weekly', '--went-ahead']);
  expect(read('open', files('open')[0]).options).toEqual(['Hourly', 'Daily (cheap)', 'Weekly']);
  await run(['ask', 'Q2?', '--rec', 'daily', '--option', 'Daily (cheap)', '--went-ahead']);
  const two = files('open').map(f => read('open', f)).find(d => d.question === 'Q2?');
  expect(two.options).toEqual(['Daily (cheap)']);
  expect(r.code).toBe(0);
});

test('owner 10 Dec: join after an answer adds the asker to the answered item and prints the answer', async () => {
  const id = idOf((await ask()).out);
  fromApp(id, {});
  const r = await run(['join', id], 'sess-B');
  expect(r.code).toBe(0);
  expect(r.out).toContain('Weekly');
  expect(read('answered', `${id}.json`).askers.map((a: any) => a.sessionId)).toContain('sess-B');
  expect(files('open')).toHaveLength(0);
  const d = read('answered', `${id}.json`);
  mkdirSync(join(root, 'store/open'), { recursive: true });
  writeFileSync(join(root, 'store/open', `${id}.json`), JSON.stringify(d));
  expect(JSON.parse((await run(['list', '--open', '--json'])).out)).toEqual([]);
  expect(files('open')).toHaveLength(0);
});

test('owner 10 Dec: many joins at once lose nobody', async () => {
  const id = idOf((await ask()).out);
  await Promise.all(['b', 'c', 'd', 'e', 'f', 'g'].map(s => run(['join', id], `sess-${s}`)));
  expect(read('open', `${id}.json`).askers).toHaveLength(7);
});

test('owner 10 Dec: check matches by most words, ignores filler, shows age and who asked', async () => {
  writeFileSync(names, JSON.stringify({ 'sess-A': { name: 'Menus work', live: true } }));
  const id = idOf((await run(['ask', 'Should the nightly cache purge run at 3am?', '--rec', 'yes', '--why', 'saves disk', '--went-ahead'])).out);
  const r = await run(['check', 'is the nightly cache purge okay at all']);
  expect(r.out).toContain(id);
  expect(r.out).toMatch(/asked \d+m ago by Menus work/);
  expect((await run(['check', 'nightly banana helicopter'])).out).toMatch(/No match/);
  expect((await run(['check', 'purge'])).out).toContain(id);
});

test('owner 10 Dec: list numbers went-ahead first, then skipped', async () => {
  await ask('Skipped one?', ['--skipped']);
  await ask('Went one?', ['--went-ahead']);
  const out = (await run(['list', '--open'])).out;
  expect(out.indexOf('Went one?')).toBeLessThan(out.indexOf('Skipped one?'));
  expect(out).toMatch(/1\. \[\S+\] Went one\?/);
});
