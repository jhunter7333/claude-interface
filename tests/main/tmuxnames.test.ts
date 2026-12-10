import { test, expect } from 'vitest';
import { runners, staleHolders, usedNames } from '../../src/main/tmuxNames';

test('of the records sharing a terminal name, all but the most recently active are stale', () => {
  expect(staleHolders([
    { id: 'old', tmuxName: 'plain-2', lastEventAt: 100 }, { id: 'new', tmuxName: 'plain-2', lastEventAt: 900 },
    { id: 'solo', tmuxName: 'plain-3', lastEventAt: 50 }, { id: 'none', tmuxName: null, lastEventAt: 1 },
  ])).toEqual(['old']);
});

test('every name a record has held counts as used, closed ones too', () => {
  expect(usedNames({ a: { tmuxName: 'plain', closedAt: 5 }, b: { tmuxName: 'plain-2' }, c: {} }).sort()).toEqual(['plain', 'plain-2']);
});

test('the session running in a terminal owns its name, found through its process (owner 10 Dec: the wrong two were closed)', () => {
  const procs = [{ pid: 50, ppid: 1, secs: 0, cmd: 'tmux' }, { pid: 60, ppid: 50, secs: 0, cmd: 'claude' }, { pid: 70, ppid: 50, secs: 0, cmd: 'zsh' }, { pid: 71, ppid: 70, secs: 0, cmd: 'claude' }];
  const live = new Map([[60, 'new-a'], [71, 'new-b']]);
  expect(runners([{ name: 'plain', pid: 60 }, { name: 'plain-2', pid: 70 }, { name: 'idle', pid: 99 }], procs, live)).toEqual(new Map([['plain', 'new-a'], ['plain-2', 'new-b']]));
});
