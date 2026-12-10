// @vitest-environment happy-dom
import { test, expect } from 'vitest';
import { guardDrops } from '../../src/renderer/guards';

test('a file dropped outside a terminal never navigates the window (review 8)', () => {
  guardDrops(document);
  for (const type of ['dragover', 'drop']) {
    const e = new Event(type, { cancelable: true, bubbles: true });
    document.body.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  }
});
