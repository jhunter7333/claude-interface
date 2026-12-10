import { test, expect } from 'vitest';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveDrop } from '../../src/main/drops';

test('a pasted image is saved under its own folder as png/jpg/gif/webp, and its path returned (owner 9 Dec)', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'drops-')), 'session-dashboard-drops');
  const p = await saveDrop(dir, new Uint8Array([1, 2, 3]).buffer, 'image/png', () => 1796786000000);
  expect(p).toBe(join(dir, 'paste-1796786000000.png'));
  expect([...readFileSync(p)]).toEqual([1, 2, 3]);
  expect((await saveDrop(dir, new Uint8Array([1]).buffer, 'image/jpeg', () => 5)).endsWith('.jpg')).toBe(true);
});

test('anything else, empty or over 20 MB is refused, and nothing is written', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'drops-')), 'd');
  await expect(saveDrop(dir, new Uint8Array([1]).buffer, 'application/x-sh')).rejects.toThrow();
  await expect(saveDrop(dir, new ArrayBuffer(0), 'image/png')).rejects.toThrow();
  await expect(saveDrop(dir, new ArrayBuffer(20 * 1024 * 1024 + 1), 'image/png')).rejects.toThrow();
  expect(existsSync(dir)).toBe(false);
});
