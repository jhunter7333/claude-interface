import { test, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Registry } from '../../src/main/registry';
import { Store } from '../../src/main/store';
import { restoreTerminals } from '../../src/main/restore';

test('after a restart: live expanded sessions reattach once, gone ones offer Resume, nothing new is started', async () => {
  const root = mkdtempSync(join(tmpdir(), 'restart-'));
  const projects = join(root, 'projects');
  mkdirSync(join(projects, 'p'), { recursive: true });
  const basic = readFileSync('tests/fixtures/basic.jsonl', 'utf8');
  for (const id of ['s1', 's2']) writeFileSync(join(projects, 'p', `${id}.jsonl`), basic.replaceAll('sess-1', id));
  const store = new Store(join(root, 'app'));
  store.update(d => { d.sessions.s1 = { tmuxName: 't1' }; d.sessions.s2 = { tmuxName: 't2' }; d.ui = { t1: { expanded: true }, t2: { expanded: true } }; });
  const tmux = { list: vi.fn(async () => [{ name: 't1', pid: 1, cwd: '/', dead: false }]), newSession: vi.fn() };
  const registry = new Registry({ tmux: tmux as any, store, projectsDir: projects, statusDir: join(root, 'none'), gitInfo: async () => ({ branch: null, diff: null, pushed: null }) });
  const pty = { attach: vi.fn() };

  await registry.start(); registry.stop();
  restoreTerminals(registry, store, pty as any);

  expect(pty.attach).toHaveBeenCalledTimes(1);
  expect(pty.attach).toHaveBeenCalledWith('t1', 't1', expect.any(Number), expect.any(Number));
  expect(registry.get('s2')).toMatchObject({ owned: false, tmuxName: 't2' });
  expect(tmux.newSession).not.toHaveBeenCalled();
});
