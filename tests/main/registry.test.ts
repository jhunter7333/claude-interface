import { describe, test, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Registry } from '../../src/main/registry';
import { Store } from '../../src/main/store';

const basic = readFileSync('tests/fixtures/basic.jsonl', 'utf8');
const fakeTmux = (alive: string[]) => ({ list: async () => alive.map(name => ({ name, pid: 1, cwd: '/tmp', dead: false })) }) as any;
const noGit = async () => ({ branch: null, diff: null, pushed: null });

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'reg-'));
  const projects = join(root, 'projects'); const status = join(root, 'status');
  mkdirSync(join(projects, 'p'), { recursive: true }); mkdirSync(status);
  writeFileSync(join(projects, 'p', 'sess-1.jsonl'), basic);
  const working = basic.split('\n').slice(0, 2).join('\n').replaceAll('sess-1', 'sess-2') + '\n';
  writeFileSync(join(projects, 'p', 'sess-2.jsonl'), working);
  writeFileSync(join(projects, 'p', 'sess-3.jsonl'), basic.replaceAll('sess-1', 'sess-3').replaceAll('"cli"', '"sdk-cli"'));
  writeFileSync(join(status, 'sess-1.json'), JSON.stringify({ rate_limits: { five_hour: { used_percentage: 38 }, seven_day: { used_percentage: 42 } } }));
  const store = new Store(join(root, 'app'));
  store.update(d => { d.sessions['sess-1'] = { tmuxName: 'fix-tests', name: 'Photo fixer' }; d.sessions['sess-2'] = { tmuxName: 'gone' }; });
  return { projects, status, store };
}

test('start rebuilds sessions from transcripts, in board order, without sdk runs', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  const snap = r.snapshot();
  expect(snap.sessions.map(s => s.id)).toEqual(['sess-1', 'sess-2']);
  expect(snap.sessions[0].state).toBe('ask');
  expect(snap.sessions[1].state).toBe('work');
  expect(snap.limits).toEqual({ fiveHour: 38, sevenDay: 42 });
});

test('stored tmux names and names come back; dead tmux sessions are not owned (Review Focus 2)', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  const [s1, s2] = r.snapshot().sessions;
  expect(s1).toMatchObject({ owned: true, tmuxName: 'fix-tests', name: 'Photo fixer' });
  expect(s2).toMatchObject({ owned: false, tmuxName: 'gone' });
});

test('a hook for a new session creates it and emits a snapshot', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start();
  const got = new Promise(res => r.once('snapshot', res));
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'new-1', at: Date.now(), payload: { cwd: '/tmp/new', prompt: 'hi' } });
  await got; r.stop();
  expect(r.snapshot().sessions.find(s => s.id === 'new-1')).toMatchObject({ state: 'work', project: 'new' });
});

test('a bind hook attaches the pending name, kind and group to the new session id', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  r.expectSession('build-1', { name: 'Build 1', kind: 'Plain', group: 'Build', lead: false, firstPrompt: 'go' });
  r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: 'new-9', at: Date.now(), payload: { cwd: '/tmp/x', dash_tmux: 'build-1' } });
  expect(r.get('new-9')).toMatchObject({ name: 'Build 1', group: 'Build', tmuxName: 'build-1' });
  expect(store.get().sessions['new-9']).toMatchObject({ tmuxName: 'build-1', group: 'Build', firstPrompt: 'go' });
});

test('a started session shows at once as a placeholder until its bind hook arrives', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux(['probe']), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  r.expectSession('probe', { name: 'Probe', kind: 'Plain', group: null, lead: false });
  expect(r.get('pending:probe')).toMatchObject({ name: 'Probe', tmuxName: 'probe', owned: true, state: 'ask', askKind: 'yourTurn', status: 'Starting — answer any question in its terminal' });
  r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: 'real-1', at: Date.now(), payload: { cwd: '/tmp/x', dash_tmux: 'probe' } });
  expect(r.get('pending:probe')).toBeUndefined();
  expect(r.get('real-1')).toMatchObject({ tmuxName: 'probe', name: 'Probe' });
  expect(store.get().sessions['pending:probe']).toBeUndefined();
});

test('a session first seen through a hook reads only the end of its transcript (review 5)', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start();
  const big = join(projects, 'p', 'old-big.jsonl');
  const pad = JSON.stringify({ type: 'progress', data: 'x'.repeat(1000) }) + '\n';
  writeFileSync(big, JSON.stringify({ type: 'ai-title', sessionId: 'old-big', aiTitle: 'Old title' }) + '\n' + pad.repeat(3000) + JSON.stringify({ type: 'ai-title', sessionId: 'old-big', aiTitle: 'New title' }) + '\n');
  r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: 'old-big', at: Date.now(), payload: { cwd: '/tmp/x', transcript_path: big } });
  await new Promise(res => setTimeout(res, 300));
  r.stop();
  expect(r.get('old-big')?.name).toBe('New title');
});

test('a transcript path outside the projects folder is ignored', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start();
  const outside = join(projects, '..', 'secret.jsonl');
  writeFileSync(outside, JSON.stringify({ type: 'ai-title', sessionId: 'x', aiTitle: 'Leaked' }) + '\n');
  r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: 'x', at: Date.now(), payload: { cwd: '/tmp/x', transcript_path: outside } });
  await new Promise(res => setTimeout(res, 300));
  r.stop();
  expect(r.get('x')?.name).toBe('');
});

test('a session the app started (bound first) still gets its transcript followed', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux(['probe']), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start();
  const tp = join(projects, 'p', 'bound-1.jsonl');
  writeFileSync(tp, JSON.stringify({ type: 'ai-title', sessionId: 'bound-1', aiTitle: 'From transcript' }) + '\n');
  r.expectSession('probe', { kind: 'Plain' });
  r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: 'bound-1', at: Date.now(), payload: { cwd: '/tmp/x', dash_tmux: 'probe', transcript_path: tp } });
  await new Promise(res => setTimeout(res, 300));
  r.stop();
  expect(r.get('bound-1')?.name).toBe('From transcript');
});

test('outside sessions without a live claude process count as ended (owner 6 Dec: 8 open, board showed 20)', async () => {
  const { projects, status, store } = setup();
  const live = mkdtempSync(join(tmpdir(), 'live-'));
  writeFileSync(join(live, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 'sess-2' }));
  writeFileSync(join(live, '999999.json'), JSON.stringify({ pid: 999999, sessionId: 'sess-1' }));
  writeFileSync(join(live, '999999.abc.key'), 'secret');
  store.update(d => { delete d.sessions['sess-1']; delete d.sessions['sess-2']; });
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, liveDir: live, gitInfo: noGit });
  await r.start(); r.stop();
  expect(r.get('sess-2')).toMatchObject({ ended: false });
  expect(r.get('sess-1')).toMatchObject({ ended: true });
});

test('sessions running in the app tmux are never marked ended', async () => {
  const { projects, status, store } = setup();
  const live = mkdtempSync(join(tmpdir(), 'live-'));
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, liveDir: live, gitInfo: noGit });
  await r.start(); r.stop();
  expect(r.get('sess-1')).toMatchObject({ owned: true, ended: false });
});

// ---- Plan 2 ----
const liveDir = (recs: { sessionId: string; name: string; status: string; nameSource?: string }[]) => {
  const d = mkdtempSync(join(tmpdir(), 'live-'));
  recs.forEach((r, i) => writeFileSync(join(d, `${i}.json`), JSON.stringify({ pid: process.pid, statusUpdatedAt: Date.now() + 1000, ...r })));
  return d;
};
const tool = (sessionId: string, id: string, name: string, input: any, at = Date.now()) =>
  ({ kind: 'transcript' as const, sessionId, entry: { t: 'assistant' as const, text: '', tools: [{ id, name, input }], usageTokens: null, at } });

test('live record name and status reach the session', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, liveDir: liveDir([{ sessionId: 'sess-1', name: 'LEAD', status: 'busy' }]) });
  await r.start(); r.stop();
  expect(r.get('sess-1')).toMatchObject({ peerName: 'LEAD', liveStatus: 'busy', state: 'work', ended: false });
});

test('a plan named in a prompt gives progress', async () => {
  const { projects, status, store } = setup();
  const dir = mkdtempSync(join(tmpdir(), 'plan-'));
  mkdirSync(join(dir, 'docs/plans'), { recursive: true });
  writeFileSync(join(dir, 'docs/plans/p9.md'), '- [x] one\n- [x] two\n- [ ] three\n');
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'sess-9', at: Date.now(), payload: { cwd: dir, prompt: 'Build docs/plans/p9.md please' } });
  await r.refreshPlans();
  expect(r.get('sess-9')!.progress).toMatchObject({ done: 2, total: 3, label: 'p9', source: 'plan' });
});

test("a running job's output progress line reaches the card; files outside the temp dirs are ignored", async () => {
  const { projects, status, store } = setup();
  const tmp = mkdtempSync(join(tmpdir(), 'claude-job-'));
  writeFileSync(join(tmp, 'b.output'), 'starting\nprogress 7/30 Run signups\n');
  const outside = join(process.cwd(), 'tests/fixtures/basic.jsonl');
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  for (const [sid, path] of [['j1', join(tmp, 'b.output')], ['j2', outside]] as const) {
    r.ingest(tool(sid, 'b1', 'Bash', { command: 'x', run_in_background: true }));
    r.ingest({ kind: 'transcript', sessionId: sid, entry: { t: 'toolResult', toolUseId: 'b1', text: 'running', isError: false, at: Date.now(), bgPath: path } });
  }
  await r.readJobOutputs();
  expect(r.get('j1')!.progress).toMatchObject({ done: 7, total: 30, label: 'Run signups', source: 'line' });
  expect(r.get('j2')!.progress).toBeNull();
});

test('a test that logs to its own file: progress comes from that log, and now / left is asked at most every 2 min, only when the log changed (owner 9 Dec)', async () => {
  const { projects, status, store } = setup();
  const tmp = mkdtempSync(join(tmpdir(), 'claude-job-'));
  const log = join(tmp, 'dish-live.log');
  writeFileSync(join(tmp, 'b.output'), 'FROZEN since 14:21\n');
  writeFileSync(log, '=== round d1 start\n=== round d1 done\nsettle 300 s 03:26:53\n');
  let t = Date.now();
  const asked: string[] = [];
  const askTest = async (prompt: string) => { asked.push(prompt); return JSON.stringify({ result: '{"now": "Round 1 of 2 done, settling", "left": "Round 2, then the menu check"}' }); };
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, now: () => t, askTest });
  await r.start(); r.stop();
  r.ingest(tool('k1', 'b1', 'Bash', { command: `S=${tmp}; bash $S/dish-live.sh > $S/dish-live.log 2>&1`, description: 'Run the dish ranking live test', run_in_background: true }));
  r.ingest({ kind: 'transcript', sessionId: 'k1', entry: { t: 'toolResult', toolUseId: 'b1', text: 'running', isError: false, at: t, bgPath: join(tmp, 'b.output') } });
  await r.readJobOutputs(true);
  await new Promise(res => setTimeout(res, 0));
  const job = () => r.get('k1')!.pending[0];
  expect(job().progress?.last).toBe('settle 300 s 03:26:53');
  expect(job().status).toMatchObject({ now: 'Round 1 of 2 done, settling', left: 'Round 2, then the menu check' });
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('round d1 done');
  t += 30_000; await r.readJobOutputs(true);                       // too soon
  t += 200_000; await r.readJobOutputs(true);                      // log unchanged
  expect(asked).toHaveLength(1);
  writeFileSync(log, '=== round d2 start\n', { flag: 'a' });
  await r.readJobOutputs(true);
  expect(asked).toHaveLength(2);
});

test('owner-named sessions that message each other form a team; auto-named and ping-only sessions stay separate (RF 4)', async () => {
  const { projects, status, store } = setup();
  const named = ['OVERSEER', 'LEAD', 'PARTNERS', 'SOLO', 'A', 'B', 'C', 'D'];
  const recs = [...named.map(name => ({ name, nameSource: 'user' })), { name: 'acme-repo-d9', nameSource: 'derived' }, { name: 'acme-repo-8b', nameSource: 'derived' }]
    .map((x, i) => ({ sessionId: `t${i}`, status: 'idle', ...x }));
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, liveDir: liveDir(recs) });
  const id = (n: string) => recs.find(x => x.name === n)!.sessionId;
  for (const x of recs) r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: x.sessionId, at: Date.now(), payload: {} });
  let k = 0;
  const send = (from: string, to: string, times: number) => { for (let i = 0; i < times; i++) r.ingest(tool(id(from), `m${k++}`, 'SendMessage', { to })); };
  send('LEAD', 'PARTNERS', 6); send('LEAD', 'OVERSEER', 2); send('OVERSEER', 'LEAD', 1); send('OVERSEER', 'PARTNERS', 3);
  send('LEAD', 'acme-repo-d9', 19); send('OVERSEER', 'acme-repo-8b', 2); // broadcasts to auto-named sessions
  send('A', 'B', 3); send('C', 'D', 2); // a second team; a one-off ping pair
  send('SOLO', 'NOBODY-LIVE', 4);
  await r.start(); r.stop();
  const by = Object.fromEntries(r.snapshot().sessions.map(s => [s.peerName, s]));
  expect(by.OVERSEER).toMatchObject({ role: 'lead', lead: true, group: 'Team · OVERSEER' }); // named overseer leads even though LEAD sent more
  expect(by.LEAD).toMatchObject({ role: 'worker', group: 'Team · OVERSEER' });
  expect(by.PARTNERS).toMatchObject({ role: 'worker', group: 'Team · OVERSEER' });
  expect(by.A).toMatchObject({ role: 'lead', group: 'Team · A' });
  expect(by.B).toMatchObject({ role: 'worker', group: 'Team · A' });
  for (const n of ['acme-repo-d9', 'acme-repo-8b', 'SOLO', 'C', 'D']) expect(by[n]).toMatchObject({ role: 'solo', group: null });
});

test('a setup group wins over automatic teams', async () => {
  const { projects, status, store } = setup();
  store.update(d => { d.sessions['t0'] = { group: 'Build team', lead: true }; d.sessions['t1'] = { group: 'Build team' }; });
  const recs = [{ sessionId: 't0', name: 'X', status: 'idle' }, { sessionId: 't1', name: 'Y', status: 'idle' }];
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, liveDir: liveDir(recs) });
  for (const x of recs) r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: x.sessionId, at: Date.now(), payload: {} });
  r.ingest(tool('t1', 'm', 'SendMessage', { to: 'X' }));
  await r.start(); r.stop();
  const by = Object.fromEntries(r.snapshot().sessions.map(s => [s.id, s]));
  expect(by.t0).toMatchObject({ group: 'Build team', role: 'lead' });
  expect(by.t1).toMatchObject({ group: 'Build team', role: 'worker' });
});

test('review I1: absolute plan paths with spaces are found', async () => {
  const { projects, status, store } = setup();
  const dir = join(mkdtempSync(join(tmpdir(), 'plan sp-')), 'Acme Repo');
  mkdirSync(join(dir, 'docs/plans'), { recursive: true });
  writeFileSync(join(dir, 'docs/plans/p10.md'), '- [x] one\n- [ ] two\n');
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'sess-10', at: Date.now(), payload: { cwd: '/', prompt: `Build ${dir}/docs/plans/p10.md now` } });
  await r.refreshPlans();
  expect(r.get('sess-10')!.progress).toMatchObject({ done: 1, total: 2, label: 'p10' });
});

test('Plan 3: a turn ending announces itself for a summary; live sessions with text are announced at start', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, liveDir: liveDir([{ sessionId: 'sess-1', name: 'X', status: 'idle' }]) });
  const ended: string[] = [];
  r.on('turnEnd', (s: any) => ended.push(s.id));
  await r.start(); r.stop();
  expect(ended).toContain('sess-1'); // live, has a last message
  expect(ended).not.toContain('sess-2'); // not live
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'n1', at: Date.now(), payload: { prompt: 'go' } });
  r.ingest({ kind: 'hook', event: 'Stop', sessionId: 'n1', at: Date.now(), payload: { last_assistant_message: 'Done.' } });
  expect(ended).toContain('n1');
});

test('project display names: data.json projectNames shows the folder "Acme Repo" as Acme on the board and to the summarizer', () => {
  const { projects, status, store } = setup();
  store.update(d => { d.projectNames = { 'Acme Repo': 'Acme' }; });
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  const ended: any[] = [];
  r.on('turnEnd', (s: any) => ended.push(s));
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'ss-1', at: Date.now(), payload: { cwd: '/Users/x/Code/Acme Repo', prompt: 'go' } });
  r.ingest({ kind: 'hook', event: 'Stop', sessionId: 'ss-1', at: Date.now(), payload: { last_assistant_message: 'Done.' } });
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'ot-1', at: Date.now(), payload: { cwd: '/Users/x/Developer/other', prompt: 'go' } });
  const byId = (id: string) => r.snapshot().sessions.find(s => s.id === id)!;
  expect(byId('ss-1').project).toBe('Acme');
  expect(byId('ot-1').project).toBe('other');
  expect(ended.at(-1).project).toBe('Acme');
  store.update(d => { d.projectNames = { other: 'Other App' }; });
  expect(byId('ot-1').project).toBe('Other App');
});

describe('focus panel data and mid-turn summaries', () => {
  const mkReg = (t: { v: number }) => { const { projects, status, store } = setup(); return new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, now: () => t.v }); };
  const tr = (r: Registry, entry: any) => r.ingest({ kind: 'transcript', sessionId: 'c1', entry });
  test('conversation keeps prompts, replies and short tool lines, newest last, capped', () => {
    const t = { v: 1_000_000 }; const r = mkReg(t);
    tr(r, { t: 'user', text: 'Build the P9 plan', at: 1 });
    tr(r, { t: 'assistant', text: 'Starting.', tools: [{ id: 'x', name: 'Bash', input: { command: 'composer test --parallel' } }, { id: 'y', name: 'Edit', input: { file_path: '/a/b/LabelResolver.php' } }], usageTokens: null, at: 2 });
    tr(r, { t: 'user', text: '<task-notification><status>completed</status></task-notification>', at: 3 });
    expect(r.conversation('c1')).toEqual([
      { who: 'you', text: 'Build the P9 plan', at: 1 },
      { who: 'claude', text: 'Starting.', at: 2 },
      { who: 'tool', text: 'Bash · composer test --parallel', at: 2 },
      { who: 'tool', text: 'Edit · LabelResolver.php', at: 2 },
    ]);
    for (let i = 0; i < 100; i++) tr(r, { t: 'assistant', text: `m${i}`, tools: [], usageTokens: null, at: 10 + i });
    expect(r.conversation('c1')).toHaveLength(60);
    expect(r.conversation('c1').at(-1)!.text).toBe('m99');
    expect(r.conversation('nope')).toEqual([]);
  });
  test('a working session is re-summarised every 5 minutes, only when it has said something new', () => {
    const t = { v: 1_000_000 }; const r = mkReg(t);
    const asked: string[] = [];
    r.on('turnEnd', (s: any) => asked.push(s.lastText));
    r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'c1', at: t.v, payload: { prompt: 'go' } });
    tr(r, { t: 'assistant', text: 'first', tools: [], usageTokens: null, at: t.v });
    r.refreshSummaries(); expect(asked).toEqual(['first']);
    t.v += 60_000; tr(r, { t: 'assistant', text: 'second', tools: [], usageTokens: null, at: t.v });
    r.refreshSummaries(); expect(asked).toEqual(['first']); // under 5 min
    t.v += 300_000; r.refreshSummaries(); expect(asked).toEqual(['first', 'second']);
    t.v += 300_000; r.refreshSummaries(); expect(asked).toEqual(['first', 'second']); // nothing new
  });
});

test('a session is marked ended only after its live record is missing twice in a row (a mid-write read is not an exit)', async () => {
  const { projects, status, store } = setup();
  const dir = liveDir([{ sessionId: 'sess-1', name: 'X', status: 'idle' }]);
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, liveDir: dir });
  await r.start(); r.stop();
  const ended = () => r.snapshot().sessions.find(s => s.id === 'sess-1')!.ended;
  expect(ended()).toBe(false);
  writeFileSync(join(dir, '0.json'), '{"pid": 1, "sessionId": "sess-'); // caught mid-write
  await (r as any).syncTmux();
  expect(ended()).toBe(false);
  await (r as any).syncTmux();
  expect(ended()).toBe(true);
  writeFileSync(join(dir, '0.json'), JSON.stringify({ pid: process.pid, sessionId: 'sess-1', name: 'X', status: 'idle' }));
  await (r as any).syncTmux();
  expect(ended()).toBe(false);
});

test('the conversation includes history read at startup, not only lines that arrive later (owner: Latest was empty)', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  expect(r.conversation('sess-1').length).toBeGreaterThan(0);
});

test("Claude Code's saved task list gives progress, even when the transcript tail never showed the tasks being made (owner 7 Dec)", async () => {
  const { projects, status, store } = setup();
  const tasks = mkdtempSync(join(tmpdir(), 'tasks-'));
  mkdirSync(join(tasks, 'sess-t'));
  const put = (n: number, subject: string, st: string) => writeFileSync(join(tasks, 'sess-t', `${n}.json`), JSON.stringify({ id: String(n), subject, status: st }));
  put(1, 'Check 8a', 'completed'); put(2, 'Build Task 24', 'completed'); put(10, 'Results file', 'pending'); put(3, 'Part 6 baseline push', 'in_progress');
  writeFileSync(join(tasks, 'sess-t', '.lock'), '');
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, tasksDir: tasks });
  await r.start(); r.stop();
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'sess-t', at: Date.now(), payload: { cwd: '/p', prompt: 'go' } });
  await r.refreshTasks();
  const s = r.get('sess-t')!;
  expect(s.tasks.map(t => t.text)).toEqual(['Check 8a', 'Build Task 24', 'Part 6 baseline push', 'Results file']);
  expect(s.progress).toMatchObject({ done: 2, total: 4, label: 'Part 6 baseline push', source: 'tasks' });
});

test('a plan the session writes itself, or an SDD ledger in another working copy, gives progress, and survives a restart (owner 8 Dec)', async () => {
  const { projects, status, store } = setup();
  const wt = mkdtempSync(join(tmpdir(), 'wt-'));
  mkdirSync(join(wt, 'docs/superpowers/plans'), { recursive: true });
  writeFileSync(join(wt, 'docs/superpowers/plans/dish.md'), '- [x] one\n- [ ] two\n- [ ] three\n- [ ] four\n');
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  r.ingest({ kind: 'hook', event: 'PreToolUse', sessionId: 'sess-w', at: Date.now(), payload: { cwd: '/elsewhere', tool_name: 'Write', tool_input: { file_path: join(wt, 'docs/superpowers/plans/dish.md') } } });
  await r.refreshPlans();
  expect(r.get('sess-w')!.progress).toMatchObject({ done: 1, total: 4, source: 'plan' });
  // The app restarts: the plan is remembered.
  const r2 = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r2.start(); r2.stop();
  r2.ingest({ kind: 'hook', event: 'SessionStart', sessionId: 'sess-w', at: Date.now(), payload: { cwd: '/elsewhere' } });
  await r2.refreshPlans();
  expect(r2.get('sess-w')!.progress).toMatchObject({ done: 1, total: 4 });

  // An SDD ledger written in another working copy names the plan it works through.
  const wt2 = mkdtempSync(join(tmpdir(), 'wt2-'));
  mkdirSync(join(wt2, 'docs/plans'), { recursive: true }); mkdirSync(join(wt2, '.superpowers/sdd/c'), { recursive: true });
  writeFileSync(join(wt2, 'docs/plans/c.md'), '### Task 1: a\n### Task 2: b\n');
  writeFileSync(join(wt2, '.superpowers/sdd/c/progress.md'), '# SDD ledger — plan: docs/plans/c.md\nTask 1: complete (x)\n');
  r.ingest({ kind: 'hook', event: 'PreToolUse', sessionId: 'sess-l', at: Date.now(), payload: { cwd: '/elsewhere', tool_name: 'Edit', tool_input: { file_path: join(wt2, '.superpowers/sdd/c/progress.md') } } });
  await r.refreshPlans();
  expect(r.get('sess-l')!.progress).toMatchObject({ done: 1, total: 2 });
});

test('a plan named in a prompt but kept in another working copy is found through its ledger there (8 Dec: Client Corrections)', async () => {
  const { projects, status, store } = setup();
  const roots = mkdtempSync(join(tmpdir(), 'dev-'));
  const wt = join(roots, 'wt-corrections');
  mkdirSync(join(wt, 'docs/plans'), { recursive: true }); mkdirSync(join(wt, '.superpowers/sdd/2026-12-06-cr'), { recursive: true });
  writeFileSync(join(wt, 'docs/plans/2026-12-06-cr.md'), '### Task 1: a\n### Task 2: b\n### Task 3: c\n');
  writeFileSync(join(wt, '.superpowers/sdd/2026-12-06-cr/progress.md'), '# SDD ledger — plan: docs/plans/2026-12-06-cr.md\nTask 1: complete (x)\nTask 2: complete (y)\n');
  const r = new Registry({ tmux: fakeTmux([]), store, projectsDir: projects, statusDir: status, gitInfo: noGit, worktreeRoots: [roots] });
  await r.start(); r.stop();
  r.ingest({ kind: 'hook', event: 'UserPromptSubmit', sessionId: 'sess-c', at: Date.now(), payload: { cwd: mkdtempSync(join(tmpdir(), 'home-')), prompt: 'Work through plans/2026-12-06-cr.md' } });
  await r.refreshPlans();
  expect(r.get('sess-c')!.progress).toMatchObject({ done: 2, total: 3 });
});

test('limitReset: true once the limit that was hit has passed its reset time, or usage is under 100% (away mode, 8 Dec)', async () => {
  const { projects, status, store } = setup();
  let now = 1_000_000;
  const write = (pct: number, resets: number) => writeFileSync(join(status, 'sess-1.json'), JSON.stringify({ rate_limits: { five_hour: { used_percentage: 10 }, seven_day: { used_percentage: pct, resets_at: resets } } }));
  write(100, 2_000); // resets at 2,000 s = 2,000,000 ms
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit, now: () => now });
  await r.start(); r.stop();
  expect(r.limitReset()).toBe(false);
  now = 2_000_001; // the status file is stale (no session runs to update it), but the reset time has passed
  expect(r.limitReset()).toBe(true);
});

test('weekly usage samples are kept and give a forecast against the reset time (owner 8 Dec)', async () => {
  const { projects, status, store } = setup();
  const H = 3_600_000, now = 100 * H;
  store.update(d => { d.usage = [{ at: now - 2 * H, pct: 40 }, { at: now - 30 * H, pct: 1 }]; });
  writeFileSync(join(status, 'sess-1.json'), JSON.stringify({ rate_limits: { seven_day: { used_percentage: 52, resets_at: (now + 72 * H) / 1000 } } }));
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit, now: () => now });
  await r.start(); r.stop();
  expect(r.snapshot().forecast).toMatchObject({ lasts: false, resetsAt: now + 72 * H });
  expect(store.get().usage).toEqual([{ at: now - 2 * H, pct: 40 }, { at: now, pct: 52 }]); // older than a day dropped
});

test('since you looked: nothing on first sight; a stored mark shows what changed; opening sets a fresh mark (owner 8 Dec)', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit, now: () => 9_000 });
  await r.start(); r.stop();
  const one = () => r.snapshot().sessions.find(s => s.id === 'sess-1')!;
  expect(one().looked ?? null).toBeNull();
  store.update(d => { d.seen = { 'sess-1': { at: 1_000, state: 'work', waitsOn: null, done: [], progressDone: 0, findings: 0 } }; });
  expect(one().looked).toEqual({ text: 'now needs you', at: 1_000 });
  r.markSeen('sess-1');
  expect(store.get().seen!['sess-1']).toMatchObject({ at: 9_000, state: 'ask' });
  expect(one().looked ?? null).toBeNull();
});

test('a hook reads the new lines at once, not on the next 2-second poll (owner 10 Dec: the Messages tab felt slow)', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop(); // timers off: only the hook can make it read
  const line = { sessionId: 'sess-2', cwd: '/tmp/proj', entrypoint: 'cli', type: 'assistant', timestamp: '2026-12-06T05:09:00.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Fresh words from the session.' }] } };
  const { appendFileSync } = await import('node:fs');
  appendFileSync(join(projects, 'p', 'sess-2.jsonl'), JSON.stringify(line) + '\n');
  r.ingest({ kind: 'hook', event: 'PreToolUse', sessionId: 'sess-2', at: Date.now(), payload: { tool_name: 'Bash' } });
  await new Promise(res => setTimeout(res, 200));
  expect(r.conversation('sess-2').map(l => l.text)).toContain('Fresh words from the session.');
});

test('a new session bound to a reused terminal name takes it from the old record, which is closed (owner 10 Dec: old cards opened new sessions)', async () => {
  const { projects, status, store } = setup();
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  r.ingest({ kind: 'hook', event: 'SessionStart', sessionId: 'new-1', at: Date.now(), payload: { cwd: '/tmp/x', dash_tmux: 'fix-tests' } });
  expect(store.get().sessions['sess-1'].tmuxName).toBeUndefined();
  expect(store.get().sessions['sess-1'].closedAt).toBeGreaterThan(0);
  expect(r.get('sess-1')!.tmuxName).toBeNull();
  expect(r.get('sess-1')!.owned).toBe(false);
  expect(store.get().sessions['new-1'].tmuxName).toBe('fix-tests');
});

test('at start, records sharing one terminal name keep it only on the most recently active (owner 10 Dec)', async () => {
  const { projects, status, store } = setup();
  store.update(d => { d.sessions['sess-2'] = { tmuxName: 'fix-tests' }; });
  const r = new Registry({ tmux: fakeTmux(['fix-tests']), store, projectsDir: projects, statusDir: status, gitInfo: noGit });
  await r.start(); r.stop();
  const holders = Object.entries(store.get().sessions).filter(([, m]) => m.tmuxName === 'fix-tests').map(([id]) => id);
  expect(holders.length).toBe(1);
  const loser = holders[0] === 'sess-1' ? 'sess-2' : 'sess-1';
  expect(store.get().sessions[loser].closedAt).toBeGreaterThan(0);
});

test('at start the session actually running in a terminal gets its name back and is open; the old holder is closed (owner 10 Dec)', async () => {
  const { projects, status, store } = setup();
  const live = mkdtempSync(join(tmpdir(), 'live-'));
  writeFileSync(join(live, '60.json'), JSON.stringify({ pid: 60, sessionId: 'sess-2' }));
  store.update(d => { d.sessions['sess-2'] = { closedAt: 5 }; }); // wrongly closed, name taken away
  const tmux = { list: async () => [{ name: 'fix-tests', pid: 60, cwd: '/tmp', dead: false }] } as any;
  const r = new Registry({ tmux, store, projectsDir: projects, statusDir: status, gitInfo: noGit, liveDir: live, procs: async () => [{ pid: 60, ppid: 1, secs: 0, cmd: 'claude' }] });
  await r.start(); r.stop();
  expect(store.get().sessions['sess-2']).toMatchObject({ tmuxName: 'fix-tests', closedAt: null });
  expect(store.get().sessions['sess-1'].tmuxName).toBeUndefined();
  expect(store.get().sessions['sess-1'].closedAt).toBeGreaterThan(0);
});
