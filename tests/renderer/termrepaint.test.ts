// @vitest-environment happy-dom
import { test, expect, vi } from 'vitest';
import { repaint } from '../../src/renderer/components/Terminal';

test('repaint rebuilds the letter cache and redraws every row (owner 7 Dec: garbled, overlapping terminal)', () => {
  const term = { rows: 30, refresh: vi.fn(), clearTextureAtlas: vi.fn() };
  repaint(term);
  expect(term.clearTextureAtlas).toHaveBeenCalled();
  expect(term.refresh).toHaveBeenCalledWith(0, 29);
  expect(() => repaint({ rows: 5, refresh: () => { throw new Error('disposed'); } })).not.toThrow();
});

test('a terminal size that cannot fit its box is never sent (8 Dec: 200x50 in a 1512-wide window hid the input box)', async () => {
  const { plausible } = await import('../../src/renderer/components/Terminal');
  expect(plausible(200, 50, 900, 600)).toBe(false); // ~4.5 px a letter: measured before the font or the page was ready
  expect(plausible(110, 34, 900, 600)).toBe(true);  // ~8 px letters, ~17 px rows
  expect(plausible(110, 34, 0, 0)).toBe(false);     // hidden
});
