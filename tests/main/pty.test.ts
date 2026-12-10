import { test, expect, vi } from 'vitest';
import { PtyHub } from '../../src/main/pty';

function fakeSpawn() {
  const procs: any[] = [];
  const spawn = vi.fn((file: string, args: string[], opts: any) => {
    const p = { file, args, opts, kill: vi.fn(), write: vi.fn(), resize: vi.fn(), dataCb: (_: string) => {}, exitCb: () => {},
      onData(cb: any) { p.dataCb = cb; return { dispose() {} }; }, onExit(cb: any) { p.exitCb = cb; return { dispose() {} }; } };
    procs.push(p); return p;
  });
  return { spawn, procs };
}

test('attach spawns one tmux client per id and forwards data', () => {
  const { spawn, procs } = fakeSpawn();
  const hub = new PtyHub(spawn as any, 'dash');
  const got: string[] = [];
  hub.on('data', (id, d) => got.push(`${id}:${d}`));
  hub.attach('s1', 'fix-tests', 120, 40);
  hub.attach('s1', 'fix-tests', 120, 40);
  expect(spawn).toHaveBeenCalledTimes(1);
  expect(procs[0].args).toEqual(['-L', 'dash', 'attach-session', '-t', '=fix-tests']);
  expect(procs[0].opts).toMatchObject({ cols: 120, rows: 40, env: expect.objectContaining({ TERM: 'xterm-256color' }) });
  procs[0].dataCb('hello');
  expect(got).toEqual(['s1:hello']);
});

test('input and resize reach the client; detach kills only the client', () => {
  const { spawn, procs } = fakeSpawn();
  const hub = new PtyHub(spawn as any, 'dash');
  hub.attach('s1', 'fix-tests', 80, 24);
  hub.input('s1', 'x'); hub.resize('s1', 100, 30);
  expect(procs[0].write).toHaveBeenCalledWith('x');
  expect(procs[0].resize).toHaveBeenCalledWith(100, 30);
  hub.detach('s1');
  expect(procs[0].kill).toHaveBeenCalledTimes(1);
  expect(spawn.mock.calls.some(c => (c[1] as string[]).includes('kill-session'))).toBe(false);
  hub.attach('s1', 'fix-tests', 80, 24);
  expect(spawn).toHaveBeenCalledTimes(2);
});

test('a client that exits on its own can be attached again', () => {
  const { spawn, procs } = fakeSpawn();
  const hub = new PtyHub(spawn as any, 'dash');
  hub.attach('s1', 't', 80, 24);
  procs[0].exitCb();
  hub.attach('s1', 't', 80, 24);
  expect(spawn).toHaveBeenCalledTimes(2);
});

test('a hidden or half-drawn terminal never shrinks the session (owner 7 Dec: it attached at 11x5)', () => {
  const procs: any[] = [];
  const hub = new PtyHub(((file: string, args: string[], opts: any) => { const p = { opts, kill: vi.fn(), write: vi.fn(), resize: vi.fn(), onData: () => {}, onExit: () => {} }; procs.push(p); return p; }) as any);
  hub.attach('s1', 'plain', 11, 5);
  expect([procs[0].opts.cols, procs[0].opts.rows]).toEqual([120, 40]);
  hub.resize('s1', 11, 5);
  expect(procs[0].resize).not.toHaveBeenCalled();
  hub.resize('s1', 90, 24);
  expect(procs[0].resize).toHaveBeenCalledWith(90, 24);
});

test('a fresh attach replaces the old client, so tmux draws the whole screen for a new view (owner 7 Dec: blank but for the spinner)', () => {
  const { spawn, procs } = fakeSpawn();
  const hub = new PtyHub(spawn as any, 'dash');
  const got: string[] = [];
  hub.on('data', (id, d) => got.push(d));
  hub.attach('s1', 'plain', 120, 40);
  hub.attach('s1', 'plain', 120, 40, true);
  expect(spawn).toHaveBeenCalledTimes(2);
  expect(procs[0].kill).toHaveBeenCalled();
  procs[0].exitCb(); // the old client's exit must not drop the new one
  expect(hub.attached()).toEqual(['s1']);
  procs[1].dataCb('full screen');
  expect(got).toEqual(['full screen']);
});
