import { describe, test, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Tmux } from '../../src/main/tmux';

const hasTmux = (() => { try { execFileSync('tmux', ['-V']); return true; } catch { return false; } })();
const server = `dash-test-${process.pid}`;
const tm = new Tmux(server);
const dir = mkdtempSync(join(tmpdir(), 'dash-'));
const poll = async (fn: () => Promise<boolean>, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };

describe.skipIf(!hasTmux)('Tmux', () => {
  afterAll(() => { try { execFileSync('tmux', ['-L', server, 'kill-server']); } catch { /* none */ } });

  test('list on a fresh server is empty', async () => {
    expect(await new Tmux(`${server}-none`).list()).toEqual([]);
  });

  test('newSession creates a session with the cwd', async () => {
    await tm.newSession('t1', dir, ['bash', '-c', 'echo hi; sleep 30']);
    const s = (await tm.list()).find(x => x.name === 't1');
    expect(s).toBeTruthy();
    expect(s!.cwd.endsWith(dir.split('/').pop()!)).toBe(true);
  });

  test('sendText types into the session', async () => {
    await tm.newSession('t2', dir, ['bash', '--norc']);
    await tm.sendText('t2', 'echo $((2+3))');
    expect(await poll(async () => /^5$/m.test(await tm.capture('t2')))).toBe(true);
  });

  test('kill removes the session', async () => {
    await tm.kill('t1');
    expect((await tm.list()).some(x => x.name === 't1')).toBe(false);
  });

  test('attachArgs targets the private server', () => {
    expect(tm.attachArgs('t2')).toEqual(['-L', server, 'attach-session', '-t', '=t2']);
  });
});

test('safeName makes a tmux-safe label', () => {
  expect(Tmux.safeName('Re-test trades!', [])).toBe('re-test-trades');
  expect(Tmux.safeName('Re-test trades', ['re-test-trades'])).toBe('re-test-trades-2');
  expect(Tmux.safeName('x'.repeat(60), []).length).toBe(40);
});

import { mergeLang } from '../../src/main/env';
test('list parsing survives a bare locale and | in folder names', () => {
  expect(Tmux.parseList('fix-it|123|0|/Users/x/a|b\nold|9|1|/tmp\n')).toEqual([
    { name: 'fix-it', pid: 123, dead: false, cwd: '/Users/x/a|b' },
    { name: 'old', pid: 9, dead: true, cwd: '/tmp' },
  ]);
});
test('a missing LANG gets UTF-8; an existing one is kept', () => {
  expect(mergeLang({})).toBe('en_US.UTF-8');
  expect(mergeLang({ LANG: 'en_AU.UTF-8' })).toBe('en_AU.UTF-8');
});

test('names are exact: closing "plain" never touches "plain-2" (review 1)', async () => {
  const t = new Tmux(`dash-exact-${process.pid}`);
  try {
    await t.newSession('plain-2', tmpdir(), ['sleep', '30']);
    await expect(t.kill('plain')).rejects.toThrow();
    await expect(t.sendText('plain', 'x')).rejects.toThrow();
    expect((await t.list()).map(s => s.name)).toEqual(['plain-2']);
  } finally { await t.kill('plain-2').catch(() => {}); }
});

test('text starting with - is typed, not read as a flag; mouse is on for scrollback (review 6, 9)', async () => {
  const t = new Tmux(`dash-dash-${process.pid}`);
  try {
    await t.newSession('cat', tmpdir(), ['cat']);
    await t.sendText('cat', '- yes');
    await new Promise(r => setTimeout(r, 300));
    expect(await t.capture('cat')).toContain('- yes');
    const { execFileSync } = await import('node:child_process');
    expect(execFileSync('tmux', ['-L', `dash-dash-${process.pid}`, 'show-options', '-gv', 'mouse']).toString().trim()).toBe('on');
  } finally { await t.kill('cat').catch(() => {}); }
});

test('a multi-line message arrives as one paste, then one Enter (owner 7 Dec: newlines submitted it in pieces)', async () => {
  const t = new Tmux(`dash-paste-${process.pid}`);
  // Like Claude Code: turns on bracketed paste, reads raw keys, reports what came inside the paste and what followed.
  const py = String.raw`
import os, sys, tty
sys.stdout.write('\x1b[?2004h'); sys.stdout.flush()
tty.setraw(0)
buf = b''
while not buf.endswith(b'\x1b[201~\r'):
    c = os.read(0, 4096)
    if not c: break
    buf += c
    if b'\r' in buf and b'\x1b[200~' not in buf: break
inner = buf.split(b'\x1b[200~')[-1].split(b'\x1b[201~')[0] if b'\x1b[200~' in buf else b''
sys.stdout.write('\r\nPASTE lines=%d ok=%s\r\n' % (len(inner.replace(b'\r\n', b'\n').replace(b'\r', b'\n').split(b'\n')) if inner else 0, buf.endswith(b'\x1b[201~\r')))
sys.stdout.flush()
import time; time.sleep(5)
`;
  try {
    await t.newSession('p', tmpdir(), ['python3', '-c', py]);
    await new Promise(r => setTimeout(r, 400));
    await t.sendText('p', 'first line\nsecond line\nthird line');
    let out = '';
    for (let i = 0; i < 30 && !/PASTE/.test(out); i++) { await new Promise(r => setTimeout(r, 100)); out = await t.capture('p'); }
    expect(out).toContain('PASTE lines=3 ok=True');
  } finally { await t.kill('p').catch(() => {}); }
});

test('a message with files always goes as one paste, even a single short line (owner 9 Dec: a dropped screenshot was typed, not attached)', async () => {
  const { asPaste } = await import('../../src/main/tmux');
  expect(asPaste('hello', false)).toBe(false);
  expect(asPaste('/tmp/a\\ b.png', true)).toBe(true);
  expect(asPaste('two\nlines', false)).toBe(true);
  expect(asPaste('x'.repeat(401), false)).toBe(true);
});
