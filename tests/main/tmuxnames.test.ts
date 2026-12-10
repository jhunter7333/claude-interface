import { test, expect } from 'vitest';
import { staleHolders, usedNames } from '../../src/main/tmuxNames';

test('of the records sharing a terminal name, all but the most recently active are stale', () => {
  expect(staleHolders([
    { id: 'old', tmuxName: 'plain-2', lastEventAt: 100 }, { id: 'new', tmuxName: 'plain-2', lastEventAt: 900 },
    { id: 'solo', tmuxName: 'plain-3', lastEventAt: 50 }, { id: 'none', tmuxName: null, lastEventAt: 1 },
  ])).toEqual(['old']);
});

test('every name a record has held counts as used, closed ones too', () => {
  expect(usedNames({ a: { tmuxName: 'plain', closedAt: 5 }, b: { tmuxName: 'plain-2' }, c: {} }).sort()).toEqual(['plain', 'plain-2']);
});
