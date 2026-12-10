import { test, expect } from 'vitest';
import { supportRequest } from '../../src/main/setups';
import { SUPPORT_NAME, openSupport } from '../../src/shared/names';

test('the support session starts in the dashboard repo with no prompt, so the owner types the ask and CLAUDE.md gives it the context (owner 9 Dec)', () => {
  expect(supportRequest('/r/session-dashboard')).toEqual({ kind: 'Plain', name: SUPPORT_NAME, cwd: '/r/session-dashboard', prompt: '' });
});

test('Support opens the support session already on the board instead of starting a second', () => {
  const s = (o: object) => ({ id: 'x', closedAt: null, ended: false, ...o }) as any;
  expect(openSupport([s({ id: 'a', name: 'Signup Speed Review' }), s({ id: 'b', name: SUPPORT_NAME })])?.id).toBe('b');
  expect(openSupport([s({ id: 'b', name: SUPPORT_NAME, closedAt: 5 }), s({ id: 'c', name: SUPPORT_NAME, ended: true })])).toBeUndefined();
});
