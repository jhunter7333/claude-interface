import { test, expect } from 'vitest';
import { mergePath } from '../../src/main/env';

test('the login shell PATH comes first, current entries are kept, nothing repeats', () => {
  expect(mergePath('/usr/bin:/bin', '/opt/homebrew/bin:/usr/bin:/Users/x/.local/bin')).toBe('/opt/homebrew/bin:/usr/bin:/Users/x/.local/bin:/bin');
});
test('no login PATH falls back to common install folders', () => {
  expect(mergePath('/usr/bin:/bin', null, '/Users/x').split(':')).toEqual(expect.arrayContaining(['/opt/homebrew/bin', '/usr/local/bin', '/Users/x/.local/bin', '/usr/bin', '/bin']));
});

test('the built app never loads the dev server address, even when it inherits one (7 Dec: black screen)', async () => {
  const { devRendererUrl } = await import('../../src/main/env');
  expect(devRendererUrl(true, { ELECTRON_RENDERER_URL: 'http://localhost:5173' })).toBeNull();
  expect(devRendererUrl(false, { ELECTRON_RENDERER_URL: 'http://localhost:5173' })).toBe('http://localhost:5173');
  expect(devRendererUrl(false, {})).toBeNull();
});

test('owner 10 Dec: a launchd start (bare PATH, no login shell answer) still finds homebrew and the local installs', () => {
  const p = mergePath('/usr/bin:/bin:/usr/sbin:/sbin', null, '/Users/x').split(':');
  expect(p.slice(0, 5)).toEqual(['/opt/homebrew/bin', '/usr/local/bin', '/Users/x/.local/bin', '/Users/x/.claude/local', '/Users/x/.npm-global/bin']);
  expect(p).toEqual(expect.arrayContaining(['/usr/bin', '/bin', '/usr/sbin', '/sbin']));
});
