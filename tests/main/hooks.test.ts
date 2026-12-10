import { spawnSync } from 'node:child_process';
import { copyFileSync } from "node:fs";
import { describe, test, expect, afterAll } from 'vitest';
import { startHookServer } from '../../src/main/hooks/server';
import { patchSettings, patchStatusline, HOOK_EVENTS, hookCommand, DECIDE_COMMAND } from '../../src/main/hooks/install';
import type { SourceEvent } from '../../src/shared/types';

const owner = {
  model: 'opus',
  hooks: {
    Stop: [{ matcher: '', hooks: [{ type: 'command', command: '~/.claude/speak-on-stop.sh' }] }],
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '~/.claude/hooks/auto-allow-bash.sh', timeout: 5 }] }],
  },
  statusLine: { type: 'command', command: '~/.claude/statusline.sh' },
};

describe('hook server', async () => {
  const got: SourceEvent[] = [];
  const srv = await startHookServer(e => got.push(e), 0, 'tok');
  afterAll(() => srv.close());
  const post = (body: string) => fetch(`http://127.0.0.1:${srv.port}/hook?k=tok`, { method: 'POST', body, headers: { 'content-type': 'application/json' } });

  test('a Stop post becomes a hook event', async () => {
    const r = await post(JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', last_assistant_message: 'hi' }));
    expect(r.status).toBe(200);
    expect(got.at(-1)).toMatchObject({ kind: 'hook', event: 'Stop', sessionId: 's1' });
  });
  test('bad JSON still gets 200 and no event', async () => {
    const n = got.length;
    expect((await post('{bad')).status).toBe(200);
    expect(got.length).toBe(n);
  });
});

describe('patchSettings', () => {
  const once = patchSettings(owner, 47821, 'tok') as any;
  test('keeps the owner hooks', () => {
    expect(once.hooks.Stop[0].hooks[0].command).toBe('~/.claude/speak-on-stop.sh');
    expect(once.hooks.PreToolUse[0]).toEqual(owner.hooks.PreToolUse[0]);
    expect(once.statusLine).toEqual(owner.statusLine);
  });
  test('adds one http hook per event', () => {
    for (const ev of HOOK_EVENTS) {
      const ours = once.hooks[ev].filter((m: any) => m.hooks.some((h: any) => String(h.command).includes('127.0.0.1:47821/hook')));
      expect(ours).toHaveLength(1);
      expect(ours[0].hooks[0]).toEqual({ type: 'command', command: hookCommand(47821, 'tok'), timeout: 3 });
    }
  });
  test('is idempotent and replaces an old port', () => {
    expect(patchSettings(once, 47821, 'tok')).toEqual(once);
    const moved = patchSettings(once, 50000, 'tok2') as any;
    expect(JSON.stringify(moved)).not.toContain('47821');
    expect(moved.hooks.Stop).toHaveLength(3); // the owner's, ours, and decide deliver
  });
  test('does not mutate its input', () => {
    patchSettings(owner, 1, 'tok');
    expect(owner.hooks.Stop).toHaveLength(1);
  });
});

describe('decide deliver hook (owner 10 Dec)', () => {
  const count = (s: any, ev: string) => (s.hooks[ev] ?? []).filter((m: any) => m.hooks.some((h: any) => /decide-hook\.sh/.test(String(h.command)))).length;
  test('owner 10 Dec: install adds the decide wrapper on PostToolUse, Stop and UserPromptSubmit once', () => {
    const twice = patchSettings(patchSettings(owner, 47821, 'tok'), 47821, 'tok') as any;
    for (const ev of ['PostToolUse', 'Stop', 'UserPromptSubmit']) expect(count(twice, ev)).toBe(1);
    for (const ev of HOOK_EVENTS) if (!['PostToolUse', 'Stop', 'UserPromptSubmit'].includes(ev)) expect(count(twice, ev)).toBe(0);
    // every other hook stays
    expect(twice.hooks.Stop[0].hooks[0].command).toBe('~/.claude/speak-on-stop.sh');
    expect(twice.hooks.PreToolUse[0]).toEqual(owner.hooks.PreToolUse[0]);
    expect(twice.hooks.Stop.filter((m: any) => m.hooks.some((h: any) => String(h.command).includes('127.0.0.1:47821/hook')))).toHaveLength(1);
  });
  test('owner 10 Dec: the command is an absolute path to the wrapper, not a PATH lookup', () => {
    expect(DECIDE_COMMAND).toMatch(/^'\/.*\/bin\/decide-hook\.sh'$/);
  });
  test('owner 10 Dec: the old decide deliver entry is replaced, not kept', () => {
    const old = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'decide deliver 2>/dev/null || true', timeout: 5 }] }], PostToolUse: [{ hooks: [{ type: 'command', command: 'decide deliver 2>/dev/null || true', timeout: 5 }] }] } };
    const out = patchSettings(old, 47821, 'tok') as any;
    expect(JSON.stringify(out)).not.toContain('decide deliver');
    expect(count(out, 'Stop')).toBe(1);
    expect(count(out, 'PostToolUse')).toBe(1);
  });
});

describe('decide-hook.sh (owner 10 Dec)', () => {
  const sh = join(__dirname, '../../bin/decide-hook.sh');
  const run = (env: Record<string, string>, stdin: string) => spawnSync('/bin/sh', [sh], { input: stdin, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: env.HOME ?? process.env.HOME!, ...env } });
  test('owner 10 Dec: runs with a bare PATH and always exits 0', () => {
    const r = run({ DECIDE_DIR: mkdtempSync(join(tmpdir(), 'dh-')) }, JSON.stringify({ session_id: 's', hook_event_name: 'Stop' }));
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
  });
  test('owner 10 Dec: a failure leaves one line in deliver.log', () => {
    const lone = mkdtempSync(join(tmpdir(), 'dh-lone-'));
    copyFileSync(sh, join(lone, 'decide-hook.sh'));
    const dir = join(lone, 'store');
    const r = spawnSync('/bin/sh', [join(lone, 'decide-hook.sh')], { input: '{}', encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: lone, DECIDE_DIR: dir } });
    expect(r.status).toBe(0);
    const lines = readFileSync(join(dir, 'deliver.log'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('decide.cjs not found');
  });
});

describe('hookCommand', () => {
  test('posts stdin to the board silently, never failing the hook', () => {
    expect(hookCommand(47821, 'tok')).toBe("curl -s -m 2 -o /dev/null -X POST -H 'content-type: application/json' --data-binary @- 'http://127.0.0.1:47821/hook?k=tok' || true");
    expect(hookCommand(47821, 'tok', 'fix-it-2')).toContain("'http://127.0.0.1:47821/hook?k=tok&dash=fix-it-2'");
  });
  test('an old http hook of ours is replaced too', () => {
    const old = { hooks: { Stop: [{ hooks: [{ type: 'http', url: 'http://127.0.0.1:47821/hook', timeout: 2 }] }] } };
    const stop = (patchSettings(old, 47821, 'tok') as any).hooks.Stop;
    expect(stop.filter((m: any) => JSON.stringify(m).includes('/hook'))).toHaveLength(1);
    expect(stop.some((m: any) => JSON.stringify(m).includes('"http"'))).toBe(false);
  });
});

describe('patchStatusline', () => {
  const script = '#!/bin/bash\nset -u\ninput=$(cat)\nmodel=$(printf "%s" "$input" | jq -r .model.id)\n';
  test('inserts one marked line after the stdin read', () => {
    const out = patchStatusline(script, '/Users/x/.claude/dash/status');
    const ls = out.split('\n');
    expect(ls[3]).toContain('# dash-status');
    expect(ls[3]).toContain('/Users/x/.claude/dash/status');
    expect(out.match(/# dash-status/g)).toHaveLength(1);
  });
  test('is idempotent', () => {
    const once = patchStatusline(script, '/d');
    expect(patchStatusline(once, '/d')).toBe(once);
  });
});

import { planInstall, applyInstall } from '../../src/main/hooks/install';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('planInstall / applyInstall', () => {
  test('plans both files, backs up, writes, then plans nothing', async () => {
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    mkdirSync(join(home, '.claude'));
    writeFileSync(join(home, '.claude/settings.json'), JSON.stringify(owner));
    writeFileSync(join(home, '.claude/statusline.sh'), '#!/bin/bash\ninput=$(cat)\necho hi\n');
    const plan = await planInstall(47821, 'tok', home);
    expect(plan.map(c => c.file.split('/').pop())).toEqual(['settings.json', 'statusline.sh']);
    await applyInstall(plan, 123);
    expect(readdirSync(join(home, '.claude')).filter(f => f.includes('dash-backup-123'))).toHaveLength(2);
    expect(readFileSync(join(home, '.claude/settings.json'), 'utf8')).toContain('speak-on-stop.sh');
    expect(await planInstall(47821, 'tok', home)).toEqual([]);
  });
});

describe('per-session bind hook', async () => {
  const got: SourceEvent[] = [];
  const srv = await startHookServer(e => got.push(e), 0, 'tok');
  afterAll(() => srv.close());
  test('?dash=<tmux name> is passed through as payload.dash_tmux', async () => {
    await fetch(`http://127.0.0.1:${srv.port}/hook?k=tok&dash=fix-it-2`, { method: 'POST', body: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's9' }), headers: { 'content-type': 'application/json' } });
    expect(got.at(-1)).toMatchObject({ event: 'SessionStart', sessionId: 's9', payload: { dash_tmux: 'fix-it-2' } });
  });
});

describe('hook server only trusts its own hooks (review 7)', async () => {
  const got: SourceEvent[] = [];
  const srv = await startHookServer(e => got.push(e), 0, 'tok');
  afterAll(() => srv.close());
  const body = JSON.stringify({ hook_event_name: 'Stop', session_id: 'evil' });
  test('a missing or wrong token is refused', async () => {
    expect((await fetch(`http://127.0.0.1:${srv.port}/hook`, { method: 'POST', body, headers: { 'content-type': 'application/json' } })).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${srv.port}/hook?k=nope`, { method: 'POST', body, headers: { 'content-type': 'application/json' } })).status).toBe(403);
    expect(got).toEqual([]);
  });
  test('a browser request (Origin header) or a non-JSON body is refused', async () => {
    expect((await fetch(`http://127.0.0.1:${srv.port}/hook?k=tok`, { method: 'POST', body, headers: { 'content-type': 'application/json', origin: 'https://evil.example' } })).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${srv.port}/hook?k=tok`, { method: 'POST', body, headers: { 'content-type': 'text/plain' } })).status).toBe(403);
    expect(got).toEqual([]);
  });
});

describe('applyInstall never writes without a backup (owner rule)', () => {
  test('a failed backup aborts and leaves the file unchanged', async () => {
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    mkdirSync(join(home, '.claude'));
    const f = join(home, '.claude/settings.json');
    writeFileSync(f, '{"a":1}');
    chmodSync(join(home, '.claude'), 0o555);
    try {
      await expect(applyInstall([{ file: f, before: '{"a":1}', after: '{"a":2}' }], 1)).rejects.toThrow();
      expect(readFileSync(f, 'utf8')).toBe('{"a":1}');
    } finally { chmodSync(join(home, '.claude'), 0o755); }
  });
});
