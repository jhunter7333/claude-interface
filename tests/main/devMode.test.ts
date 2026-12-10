import { test, expect } from 'vitest';
import { devPlan } from '../../src/main/devMode';

test('owner 10 Dec: the live app keeps today\'s names, ports and files', () => {
  const p = devPlan({});
  expect(p.dev).toBe(false);
  expect(p.userData('/u/Claude Interface')).toBe('/u/Claude Interface');
  expect([p.tmuxServer, p.hookPort, p.installHooks, p.writeQueueFiles, p.phonePort, p.pushPhones]).toEqual(['dash', undefined, true, true, 47822, true]);
  expect(p.heavyLock('/h')).toBe('/h/.dash/heavy.lock');
  expect(p.notifyTitle('Ask')).toBe('Ask');
  expect(p.windowTitle).toBe('Claude Interface');
});
test('owner 10 Dec: DASH_DEV=1 is fully separate: own data, tmux, port, lock; no hooks, no dq files, no phone pushes', () => {
  const p = devPlan({ DASH_DEV: '1' });
  expect(p.userData('/u/Claude Interface')).toBe('/u/Claude Interface-dev');
  expect([p.tmuxServer, p.hookPort, p.installHooks, p.writeQueueFiles, p.phonePort, p.pushPhones]).toEqual(['dash-dev', 0, false, false, 47832, false]);
  expect(p.heavyLock('/h')).toBe('/h/.dash-dev/heavy.lock');
  expect(p.notifyTitle('Ask')).toBe('DEV · Ask');
  expect(p.windowTitle).toBe('Claude Interface (dev)');
});
test('owner 10 Dec: only the exact value 1 turns dev mode on', () => {
  expect(devPlan({ DASH_DEV: '0' }).dev).toBe(false);
  expect(devPlan({ DASH_DEV: '' }).dev).toBe(false);
});
test('owner 10 Dec: the dev copy never writes the session names file', () => {
  expect(devPlan({}).writeSessionNames).toBe(true);
  expect(devPlan({ DASH_DEV: '1' }).writeSessionNames).toBe(false);
});
test('owner 10 Dec: the dev copy has its own decisions folder', () => {
  expect(devPlan({}).decisionsDir('/h')).toBe('/h/.claude/decisions');
  expect(devPlan({ DASH_DEV: '1' }).decisionsDir('/h')).toBe('/h/.claude/decisions-dev');
});
