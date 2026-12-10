import { test, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitInfo } from '../../src/main/git';

const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe' }).toString();

test('branch, diff and pushed from a real repo with a remote', async () => {
  const root = mkdtempSync(join(tmpdir(), 'git-'));
  const bare = join(root, 'remote.git'); const wd = join(root, 'wd');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  execFileSync('git', ['clone', '-q', bare, wd], { stdio: 'pipe' });
  g(wd, 'config', 'user.email', 't@t'); g(wd, 'config', 'user.name', 't');
  writeFileSync(join(wd, 'a.txt'), 'x\n'); g(wd, 'add', '.'); g(wd, 'commit', '-qm', 'init'); g(wd, 'push', '-q', 'origin', 'main');
  g(wd, 'remote', 'set-head', 'origin', 'main');
  g(wd, 'checkout', '-qb', 'feat/x');
  writeFileSync(join(wd, 'b.txt'), '1\n2\n3\n'); g(wd, 'add', '.'); g(wd, 'commit', '-qm', 'b');
  const before = await gitInfo(wd);
  expect(before.branch).toBe('feat/x');
  expect(before.diff).toEqual({ added: 3, removed: 0, files: 1 });
  expect(before.pushed).toBe(false);
  g(wd, 'push', '-q', '-u', 'origin', 'feat/x');
  const after = await gitInfo(wd);
  expect(after.pushed).toBe(true);
  expect(after.diff).toEqual({ added: 3, removed: 0, files: 1 });
});

test('not a repo gives nulls', async () => {
  expect(await gitInfo(mkdtempSync(join(tmpdir(), 'nogit-')))).toEqual({ branch: null, diff: null, pushed: null });
});
