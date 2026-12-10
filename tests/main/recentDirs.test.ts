import { test, expect } from 'vitest';
import { recentDirs } from '../../src/main/recentDirs';

test('owner 10 Dec: project buttons skip folders that no longer exist, keep order, drop repeats', () => {
  const live = new Set(['/Users/x/Code/Milkcrate', '/Users/x/Code/Claude Interface']);
  const got = recentDirs(['/Users/x/Herd/Side Street', '/Users/x/Code/Milkcrate', null, '/Users/x/Code/Milkcrate', '/Users/x/Code/Claude Interface'], p => live.has(p));
  expect(got).toEqual(['/Users/x/Code/Milkcrate', '/Users/x/Code/Claude Interface']);
});
