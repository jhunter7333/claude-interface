import { describe, test, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeCommand, DEFAULT_TEMPLATES, startSetup, overseerSetup, saveSetup, countTasks, planProgress, newSession, startNew } from '../../src/main/setups';
import { Store } from '../../src/main/store';
import { hookCommand } from '../../src/main/hooks/install';
import type { Setup } from '../../src/shared/types';

const req = (kind: any, extra = {}) => ({ prompt: 'fix it', cwd: '/p', kind, name: 'x', ...extra });

test('claudeCommand prefixes each kind template', () => {
  // Owner 10 Dec: Planning became "Interview me": questions first, then a spec a fresh session builds from.
  expect(claudeCommand(req('Planning'))[1]).toMatch(/^Interview me first; don't change code\..*one at a time.*recommend.*spec.*docs\/specs\/.*stop.*fix it$/s);
  expect(claudeCommand(req('Build from a plan', { planPath: '/p/plan.md' }))).toEqual(['claude', 'Implement the plan at /p/plan.md. fix it']);
  expect(claudeCommand(req('Fix tests'))[1]).toMatch(/^Find the failing tests.*fix it$/);
  expect(claudeCommand(req('Plain'))).toEqual(['claude', 'fix it']);
  expect(claudeCommand(req('Plain', { prompt: '' }))).toEqual(['claude']);
  expect(claudeCommand(req('Planning'), { Planning: 'Think first. ' })).toEqual(['claude', 'Think first. fix it']);
});

function deps() {
  const tmux = { newSession: vi.fn(async () => {}), list: vi.fn(async () => []) };
  const onCreated = vi.fn();
  return { tmux: tmux as any, onCreated, hookPort: 47821, hookToken: 'tok', exec: vi.fn(async (_c: string, _a: string[], _o: any) => {}) };
}

test('startSetup creates the worktree once, runs afterCreate there, then starts each session in the group', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'repo-'));
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'i']);
  const wt = join(repo, '..', `wt-${Date.now()}`);
  const setup: Setup = { name: 'Re-test', sessions: [
    { name: 'Lead', cwd: repo, kind: 'Plain', prompt: 'lead', lead: true },
    { name: 'Fixer', cwd: wt, kind: 'Fix tests', prompt: 'fix', worktree: { branch: 'fix/a', base: 'main', path: wt, afterCreate: ['echo hi'] } },
  ] };
  const d = deps();
  expect(await startSetup(setup, d)).toEqual({ ok: true });
  expect(existsSync(join(wt, '.git'))).toBe(true);
  expect(d.exec).toHaveBeenCalledWith('/bin/sh', ['-c', 'echo hi'], { cwd: wt });
  expect(d.tmux.newSession).toHaveBeenCalledTimes(2);
  expect(d.onCreated.mock.calls.map(c => c[0])).toMatchObject([{ name: 'Lead', group: 'Re-test', lead: true }, { name: 'Fixer', group: 'Re-test', lead: false }]);
  const again = deps();
  expect(await startSetup(setup, again)).toEqual({ ok: true });
  expect(again.exec).not.toHaveBeenCalled();
});

test('an afterCreate failure stops before any session starts', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'repo-'));
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'i']);
  const wt = join(repo, '..', `wt-f-${Date.now()}`);
  const d = deps();
  d.exec.mockRejectedValueOnce(new Error('composer failed'));
  const r = await startSetup({ name: 'S', sessions: [{ name: 'A', cwd: wt, kind: 'Plain', prompt: '', worktree: { branch: 'b', base: 'main', path: wt, afterCreate: ['composer install'], repo } }] }, d);
  expect(r).toMatchObject({ ok: false });
  expect((r as any).reason).toContain('composer install');
  expect(d.tmux.newSession).not.toHaveBeenCalled();
});

test('Overseer + workers 4 gives 5 sessions, one lead, one group', () => {
  const s = overseerSetup(req('Overseer + workers', { name: 'Build', workers: 4 }));
  expect(s.sessions.map(x => x.name)).toEqual(['Build lead', 'Build 1', 'Build 2', 'Build 3', 'Build 4']);
  expect(s.sessions.filter(x => x.lead)).toHaveLength(1);
  expect(s.name).toBe('Build');
});

test('saveSetup captures open owned sessions and round-trips through the Store', () => {
  const dir = mkdtempSync(join(tmpdir(), 'st-'));
  const store = new Store(dir);
  const sessions: any[] = [
    { id: 'a', name: 'A', cwd: '/a', kind: 'Plain', owned: true, closedAt: null, lead: true },
    { id: 'b', name: 'B', cwd: '/b', kind: 'Fix tests', owned: false, closedAt: null },
  ];
  store.update(d => { d.sessions.a = { firstPrompt: 'go' } as any; });
  saveSetup('Morning', sessions, store);
  expect(new Store(dir).get().setups).toEqual([{ name: 'Morning', sessions: [{ name: 'A', cwd: '/a', kind: 'Plain', prompt: 'go', lead: true }] }]);
});

test('countTasks counts checkboxes, else task headings', () => {
  const p = join(mkdtempSync(join(tmpdir(), 'plan-')), 'p.md');
  writeFileSync(p, '### Task 1\n- [ ] a\n- [x] b\n### Task 2\n- [ ] c\n');
  expect(countTasks(p)).toEqual({ done: 1, total: 3 });
  writeFileSync(p, '### Task 1: x\n### Task 2: y\n');
  expect(countTasks(p)).toEqual({ done: 0, total: 2 });
});

test('newSession picks a free tmux name and reports the new session', async () => {
  const d = deps();
  d.tmux.list.mockResolvedValue([{ name: 'fix-it' }]);
  await newSession(req('Plain', { name: 'Fix it' }), d);
  const [name, cwd, cmd] = d.tmux.newSession.mock.calls[0] as any;
  expect([name, cwd]).toEqual(['fix-it-2', '/p']);
  expect(cmd.slice(0, 3)).toEqual(['claude', '-n', 'Fix it']);
  expect(cmd[3]).toBe('--settings');
  expect(JSON.parse(cmd[4]).hooks.SessionStart[0].hooks[0]).toEqual({ type: 'command', command: hookCommand(47821, 'tok', 'fix-it-2'), timeout: 3 });
  expect(cmd.slice(-2)).toEqual(['--', 'fix it']);
  expect(d.onCreated).toHaveBeenCalledWith(expect.objectContaining({ tmuxName: 'fix-it-2', name: 'Fix it' }));
});

describe('planProgress (spec §15)', () => {
  const repo = () => { const r = mkdtempSync(join(tmpdir(), 'repo-')); mkdirSync(join(r, 'docs/superpowers/plans'), { recursive: true }); return r; };
  test('ledger Task N: complete lines against ### Task headings', () => {
    const r = repo(); const p = join(r, 'docs/superpowers/plans/2026-12-06-p9.md');
    writeFileSync(p, '### Task 1: a\n- [ ] step\n### Task 2: b\n- [ ] step\n### Task 3: c\n');
    mkdirSync(join(r, '.superpowers/sdd/2026-12-06-p9'), { recursive: true });
    writeFileSync(join(r, '.superpowers/sdd/2026-12-06-p9/progress.md'), '# ledger\nTask 1: complete (x)\nTask 2: Ruling: y\nTask 2: complete (z)\nTask 1: complete (again)\n');
    expect(planProgress(p)).toMatchObject({ done: 2, total: 3, current: '3 · c', items: [{ n: '1', t: 'a', done: true }, { n: '2', t: 'b', done: true }, { n: '3', t: 'c', done: false }] });
  });
  test('a ledger that says done, COMPLETE or DEPLOYED counts too; "now" is past the furthest done task (owner 9 Dec: stuck on Task 0)', () => {
    const r = repo(); const p = join(r, 'docs/superpowers/plans/2026-12-08-speed.md');
    writeFileSync(p, '### Task 0: Coordination\n### Task 1: a\n### Task 2: b\n### Task 3: c\n### Task 4: d\n### Task 5: e\n');
    mkdirSync(join(r, '.superpowers/sdd/2026-12-08-speed'), { recursive: true });
    const ledger = (x: string) => writeFileSync(join(r, '.superpowers/sdd/2026-12-08-speed/progress.md'), x);
    ledger('Task 0: done by controller — messages sent\nTask 1: complete (x)\nTask 2: DEPLOYED dev 7b111ec\nTask 3: COMPLETE — bench PASS\nTask 4: implementer DONE_WITH_CONCERNS (abc)\nTask 4: dispatched\n');
    expect(planProgress(p)).toMatchObject({ done: 4, total: 6, current: '4 · d' });
    // A step skipped near the start is not where it is now.
    ledger('Task 1: complete\nTask 2: complete\nTask 3: complete\n');
    expect(planProgress(p)).toMatchObject({ done: 3, current: '4 · d' });
  });
  test('no ledger: unticked checkboxes give no bar; some ticked do (RF 3)', () => {
    const r = repo(); const p = join(r, 'docs/superpowers/plans/x.md');
    writeFileSync(p, '### Task 1\n- [ ] a\n- [ ] b\n');
    expect(planProgress(p)).toBeNull();
    writeFileSync(p, '- [x] a\n- [ ] b\n');
    expect(planProgress(p)).toEqual({ done: 1, total: 2 });
  });
});

describe('plan found from the working folder (7 Dec)', () => {
  test('ledgerPlan reads the newest SDD ledger first line; planProgress names the current task', async () => {
    const { ledgerPlan } = await import('../../src/main/setups');
    const r = mkdtempSync(join(tmpdir(), 'repo-')); mkdirSync(join(r, 'docs/superpowers/plans'), { recursive: true });
    const p = join(r, 'docs/superpowers/plans/2026-12-05-one-door.md');
    writeFileSync(p, '### Task 1: Map the doors\n### Task 2: Record tapes\n### Task 3: Part 2 proof and close\n');
    mkdirSync(join(r, '.superpowers/sdd/2026-12-05-one-door'), { recursive: true });
    writeFileSync(join(r, '.superpowers/sdd/2026-12-05-one-door/progress.md'), `# SDD ledger — plan: ${p}\nTask 1: complete (a)\nTask 2: complete (b)\n`);
    expect(ledgerPlan(r)).toBe(p);
    expect(ledgerPlan(join(r, 'src'))).toBe(p); // a sub-folder of the repo still finds it
    expect(planProgress(p)).toMatchObject({ done: 2, total: 3, current: '3 · Part 2 proof and close' });
    expect(ledgerPlan(mkdtempSync(join(tmpdir(), 'none-')))).toBeNull();
  });
});

describe('New session window fixes (owner 7 Dec)', () => {
  test('no name typed: Claude Code names the session from the message (no -n), tmux gets a plain name', async () => {
    const d = deps();
    await newSession(req('Plain', { name: '' }), d);
    const [name, , cmd] = d.tmux.newSession.mock.calls[0] as any;
    expect(name).toBe('plain');
    expect(cmd).not.toContain('-n');
    expect(d.onCreated.mock.calls[0][0].name).toBeUndefined();
  });

  test('Fix tests has its own instructions: failing tests only, not the whole suite', () => {
    const [, text] = claudeCommand(req('Fix tests'));
    expect(text).toMatch(/failing tests/i);
    expect(text).toMatch(/not the whole suite/i);
    expect(text.endsWith('fix it')).toBe(true);
  });

  test('Overseer + workers: the lead is told its workers and how to hand out work; workers wait for the lead', () => {
    const s = overseerSetup(req('Overseer + workers', { name: 'Build', workers: 2 }));
    const [lead, w1] = s.sessions;
    expect(lead.prompt).toContain('"Build 1"');
    expect(lead.prompt).toContain('"Build 2"');
    expect(lead.prompt).toMatch(/SendMessage/);
    expect(lead.prompt.endsWith('fix it')).toBe(true);
    expect(w1.prompt).toContain('"Build lead"');
    expect(overseerSetup(req('Overseer + workers', { name: '' })).name).toMatch(/^Team \d\d:\d\d$/);
  });

  test('saveSetup records a git worktree, and startSetup re-creates it on its existing branch', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'repo-'));
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'i']);
    const wt = join(repo, '..', `wt-s-${Date.now()}`);
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '-b', 'feat/x', wt, 'main']);
    const store = new Store(mkdtempSync(join(tmpdir(), 'st-')));
    saveSetup('W', [{ id: 'a', name: 'A', cwd: wt, kind: 'Plain', owned: true, closedAt: null } as any], store);
    const saved = store.get().setups[0];
    expect(saved.sessions[0].worktree).toMatchObject({ branch: 'feat/x', afterCreate: [] });
    expect(saved.sessions[0].worktree!.path.endsWith(wt.split('/').pop()!)).toBe(true);
    execFileSync('git', ['-C', repo, 'worktree', 'remove', wt]);
    expect(await startSetup(saved, deps())).toEqual({ ok: true });
    expect(execFileSync('git', ['-C', wt, 'branch', '--show-current']).toString().trim()).toBe('feat/x');
  });
});

describe('new kinds and options (owner 7 Dec)', () => {
  const gitRepo = () => {
    const repo = mkdtempSync(join(tmpdir(), 'repo-'));
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'i']);
    return repo;
  };

  test('Review changes nothing; Investigate explains the cause before fixing; a handoff is read and carried on', () => {
    expect(claudeCommand(req('Review'))[1]).toMatch(/^Review only; change nothing.*fix it$/s);
    expect(claudeCommand(req('Investigate'))[1]).toMatch(/cause.*before.*fix it$/s);
    expect(claudeCommand(req('Pick up a handoff', { handoffPath: '/p/HANDOFF.md' }))[1]).toMatch(/\/p\/HANDOFF\.md.*fix it$/s);
  });

  test('Explain first goes before everything else, for any kind', () => {
    const [, text] = claudeCommand(req('Planning', { explainFirst: true }));
    expect(text).toMatch(/^First explain.*wait.*"go"\. Interview me first/s);
    expect(claudeCommand(req('Plain', { prompt: '', explainFirst: true }))).toHaveLength(2);
  });

  test('a model choice is passed to claude; joining a team sets the group', async () => {
    const d = deps();
    await newSession(req('Plain', { model: 'sonnet', group: 'OVERSEER' }), d);
    const cmd = (d.tmux.newSession.mock.calls[0] as any)[2];
    expect(cmd.slice(cmd.indexOf('--model'), cmd.indexOf('--model') + 2)).toEqual(['--model', 'sonnet']);
    expect(d.onCreated.mock.calls[0][0]).toMatchObject({ group: 'OVERSEER', lead: false });
    const plain = deps();
    await newSession(req('Plain'), plain);
    expect((plain.tmux.newSession.mock.calls[0] as any)[2]).not.toContain('--model');
  });

  test('New worktree: the session starts in a fresh worktree on its own branch beside the repo', async () => {
    const repo = gitRepo();
    const d = deps();
    expect(await startNew(req('Plain', { cwd: repo, name: 'Fix photos', worktree: true }), d, new Date(2026, 11, 7, 9, 5))).toEqual({ ok: true });
    const cwd = (d.tmux.newSession.mock.calls[0] as any)[1] as string;
    expect(cwd).toBe(join(`${repo}-worktrees`, 'fix-photos-1207-0905'));
    expect(execFileSync('git', ['-C', cwd, 'branch', '--show-current']).toString().trim()).toBe('session/fix-photos-1207-0905');
    const r = await startNew(req('Plain', { cwd: mkdtempSync(join(tmpdir(), 'nogit-')), worktree: true }), deps());
    expect(r).toMatchObject({ ok: false });
    expect((r as any).reason).toMatch(/not a git/i);
  });

  test('a new worktree gets its installs (composer, npm) but never a copy of .env (owner 7 Dec)', async () => {
    const repo = gitRepo();
    writeFileSync(join(repo, 'composer.json'), '{}'); writeFileSync(join(repo, 'package-lock.json'), '{}');
    execFileSync('git', ['-C', repo, 'add', '.']); execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'deps']);
    writeFileSync(join(repo, '.env'), 'SECRET=1');
    const ran: string[] = [];
    const d = { ...deps(), exec: async (c: string, a: string[], o: { cwd: string }) => { ran.push(`${a.at(-1)} @ ${o.cwd}`); return {}; } };
    expect(await startNew(req('Plain', { cwd: repo, name: 'Deps', worktree: true }), d, new Date(2026, 11, 7, 9, 5))).toEqual({ ok: true });
    const wt = join(`${repo}-worktrees`, 'deps-1207-0905');
    expect(ran).toEqual([`composer install --no-interaction @ ${wt}`, `npm ci @ ${wt}`]);
    expect(existsSync(join(wt, '.env'))).toBe(false);
    // An install that fails still starts the session; Claude is told in its first message.
    const bad = { ...deps(), exec: async () => { throw new Error('no composer'); } };
    expect(await startNew(req('Plain', { cwd: repo, name: 'Deps2', worktree: true }), bad, new Date(2026, 11, 7, 9, 6))).toEqual({ ok: true });
    expect(((bad.tmux.newSession.mock.calls[0] as any)[2] as string[]).at(-1)).toMatch(/composer install --no-interaction.*failed/);
    // A plain worktree with neither file runs nothing.
    const plain = gitRepo(), none: string[] = [];
    await startNew(req('Plain', { cwd: plain, name: 'X', worktree: true }), { ...deps(), exec: async (c: string, a: string[]) => { none.push(a.join(' ')); return {}; } });
    expect(none).toEqual([]);
  });

  test('a team takes the model, explain-first and worktree too', async () => {
    const repo = gitRepo();
    const d = deps();
    await startNew(req('Overseer + workers', { cwd: repo, name: 'Build', workers: 2, model: 'opus', explainFirst: true, worktree: true }), d, new Date(2026, 11, 7, 9, 5));
    const calls = d.tmux.newSession.mock.calls as any[];
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map(c => c[1]))).toEqual(new Set([join(`${repo}-worktrees`, 'build-1207-0905')]));
    expect(calls.every(c => c[2].includes('--model') && c[2].includes('opus'))).toBe(true);
    expect(calls[0][2].at(-1)).toMatch(/^First explain/);
    expect(calls[1][2].at(-1)).not.toMatch(/^First explain/);
  });
});

test('ledger lines written as "- Task 1/2/17: complete" count every task in them (8 Dec: Client Corrections showed none done)', async () => {
  const { planProgress } = await import('../../src/main/setups');
  const r = mkdtempSync(join(tmpdir(), 'led-'));
  mkdirSync(join(r, 'docs/plans'), { recursive: true }); mkdirSync(join(r, '.superpowers/sdd/p'), { recursive: true });
  writeFileSync(join(r, 'docs/plans/p.md'), [1, 2, 3, 4, 17].map(n => `### Task ${n}: t${n}`).join('\n'));
  writeFileSync(join(r, '.superpowers/sdd/p/progress.md'), '# SDD ledger — plan: docs/plans/p.md\n- Task 1/2/17: complete (commits a..b)\n- Task 3 impl done: x\n- Task 3/4: minor (deferred): y\n');
  expect(planProgress(join(r, 'docs/plans/p.md'))).toMatchObject({ done: 3, total: 5 });
});

test('owner 10 Dec: the Decisions template lists, takes shorthand, delivers, records', () => {
  const t = DEFAULT_TEMPLATES.Decisions;
  for (const re of [/decide list --open --json/, /rules-pending/, /1 yes/, /decide answer/, /product-rules\.md/, /undo/, /summary/]) expect(t).toMatch(re);
});

test('owner 10 Dec: the Decisions template never relays or messages sessions', () => {
  const t = DEFAULT_TEMPLATES.Decisions;
  expect(t).toMatch(/never message another session/);
  expect(t).toMatch(/never answer anything that is not in `decide list`/);
  expect(t).not.toMatch(/ListAgents|--delivered|send it with SendMessage/);
  expect(t).toMatch(/exactly as `decide list --open` numbers them/);
});

test('newSession never reuses a terminal name a past session held, even when that terminal is gone (owner 10 Dec)', async () => {
  const d = { ...deps(), usedNames: () => ['plain', 'plain-2'] };
  d.tmux.list.mockResolvedValue([]);
  await newSession(req('Plain', { name: '' }), d);
  expect(d.tmux.newSession.mock.calls[0][0]).toBe('plain-3');
});
