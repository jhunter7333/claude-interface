import { test, expect } from 'vitest';
import { fitFactor, nextZoom } from '../../src/main/fit';

test('the board is laid out for 1360 × 860 and shrinks as a whole to fit a smaller window, never grows (owner 7 Dec: smaller was unreadable at 1600 × 1000)', () => {
  expect(fitFactor(1800, 1100)).toBe(1);
  expect(fitFactor(1020, 860)).toBe(0.75);
  expect(fitFactor(1360, 688)).toBe(0.8);
});

test('the owner\'s own ⌘+ / ⌘− stays on top of the fit when the window changes size', () => {
  expect(nextZoom(0.9, 0.75, 1)).toBeCloseTo(1.2);
  expect(nextZoom(0.75, 0.75, 0.8)).toBeCloseTo(0.8);
});

test('a laptop-sized window (anything under about 1700 × 1050) counts as small for the layout, without shrinking (owner 7 Dec)', async () => {
  const { isSmall } = await import('../../src/main/fit');
  expect(isSmall(1512, 945)).toBe(true);   // the MacBook screen
  expect(isSmall(2880, 1590)).toBe(false); // the Studio Display
  expect(isSmall(1800, 1000)).toBe(true);
});
