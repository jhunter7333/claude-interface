import { test, expect } from 'vitest';
import { forecast, perSession } from '../../src/main/forecast';
import { forecastLine } from '../../src/shared/names';

const H = 3_600_000;
const NOW = new Date(2026, 11, 8, 13, 0).getTime(); // Tue 8 Dec, 1 pm local
const RESET = new Date(2026, 11, 11, 1, 0).getTime(); // Fri 11 Dec, 1 am local

test('needs half an hour of samples', () => {
  expect(forecast([{ at: NOW - 20 * 60_000, pct: 40 }, { at: NOW, pct: 41 }], NOW, RESET)).toBeNull();
});

test('no reset time, no forecast', () => {
  expect(forecast([{ at: NOW - 2 * H, pct: 40 }, { at: NOW, pct: 52 }], NOW, null)).toBeNull();
});

test('40% to 52% over two hours runs out in about 8 hours, before Friday’s reset', () => {
  const f = forecast([{ at: NOW - 2 * H, pct: 40 }, { at: NOW - H, pct: 46 }, { at: NOW, pct: 52 }], NOW, RESET)!;
  expect(f.lasts).toBe(false);
  expect(Math.abs(f.runsOutAt! - (NOW + 8 * H))).toBeLessThan(60_000);
  expect(f.resetsAt).toBe(RESET);
});

test('fits only the last three hours', () => {
  const old = [{ at: NOW - 10 * H, pct: 0 }, { at: NOW - 9 * H, pct: 30 }];
  const f = forecast([...old, { at: NOW - 2 * H, pct: 40 }, { at: NOW, pct: 41 }], NOW, RESET)!;
  expect(f.lasts).toBe(true);
});

test('flat or falling usage lasts', () => {
  expect(forecast([{ at: NOW - H, pct: 40 }, { at: NOW, pct: 40 }], NOW, RESET)).toEqual({ runsOutAt: null, resetsAt: RESET, lasts: true, perHour: 0 });
  expect(forecast([{ at: NOW - H, pct: 60 }, { at: NOW, pct: 3 }], NOW, RESET)!.lasts).toBe(true); // reset or new account
});

test('forecastLine says when, in local 12-hour time rounded to the hour', () => {
  expect(forecastLine({ runsOutAt: null, resetsAt: RESET, lasts: true }, NOW)).toBe('lasts until reset · Fri 1 am');
  const thu3 = new Date(2026, 11, 10, 14, 50).getTime();
  expect(forecastLine({ runsOutAt: thu3, resetsAt: RESET, lasts: false }, NOW)).toBe('runs out Thu ~3 pm · resets Fri 1 am');
  expect(forecastLine({ runsOutAt: NOW + 3 * H, resetsAt: RESET, lasts: false }, NOW)).toBe('runs out today ~4 pm · resets Fri 1 am');
});

test('the forecast says how fast the week is going, in percent an hour', () => {
  const H = 3_600_000, now = 10 * H;
  const f = forecast([{ at: now - 2 * H, pct: 30 }, { at: now - H, pct: 32 }, { at: now, pct: 34 }], now, now + 100 * H);
  expect(f!.perHour).toBeCloseTo(2, 5);
});

test("each session's share of the last hour's spend, as percent of the week an hour (owner 10 Dec)", () => {
  const H = 3_600_000, now = 10 * H;
  const logs = { a: [{ at: now - 10 * 60_000, w: 300 }, { at: now - 2 * H, w: 9999 }], b: [{ at: now - 5 * 60_000, w: 100 }], c: [] };
  expect(perSession(logs, 2, now)).toEqual({ a: 1.5, b: 0.5 }); // the 2-hour-old spend does not count; c spent nothing
  expect(perSession(logs, 0, now)).toEqual({});
});
