import { test, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../../src/main/store';

test('updates persist across reloads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'store-'));
  new Store(dir).update(d => { d.sessions.s1 = { name: 'Fix', tmuxName: 'fix', expanded: true }; });
  expect(new Store(dir).get().sessions.s1).toEqual({ name: 'Fix', tmuxName: 'fix', expanded: true });
});

test('a leftover temp file from a crash does not break loading', () => {
  const dir = mkdtempSync(join(tmpdir(), 'store-'));
  new Store(dir).update(d => { d.setups = [{ name: 'A', sessions: [] }]; });
  writeFileSync(join(dir, 'data.json.tmp'), '{"half');
  expect(new Store(dir).get().setups).toEqual([{ name: 'A', sessions: [] }]);
});

test('missing or corrupt file starts empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'store-'));
  writeFileSync(join(dir, 'data.json'), 'nope');
  expect(new Store(dir).get()).toEqual({ sessions: {}, setups: [] });
});
