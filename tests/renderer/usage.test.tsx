// @vitest-environment happy-dom
import { test, expect } from 'vitest';
import { render } from '@testing-library/preact';
import { UsageRing } from '../../src/renderer/components/UsageRing';

const H = 3_600_000;
test('the forecast line sits beside the ring, orange only when it runs out before the reset (owner 8 Dec, option A)', () => {
  const now = Date.now();
  const late = render(<UsageRing week={52} fiveHour={null} forecast={{ runsOutAt: now + 8 * H, resetsAt: now + 72 * H, lasts: false }} />);
  // Two short lines like "20% / this week" (a one-line forecast pushed the account button over the session count).
  expect(late.container.querySelector('.fc.late b')!.textContent).toMatch(/^runs out /);
  expect(late.container.querySelector('.fc.late small')!.textContent).toMatch(/^resets /);
  const ok = render(<UsageRing week={20} fiveHour={null} forecast={{ runsOutAt: null, resetsAt: now + 72 * H, lasts: true }} />);
  expect(ok.container.querySelector('.fc:not(.late) b')!.textContent).toBe('lasts until reset');
  expect(ok.container.querySelector('.fc:not(.late) small')!.textContent).toMatch(/^resets /);
  const none = render(<UsageRing week={20} fiveHour={null} forecast={null} />);
  expect(none.container.querySelector('.fc')).toBeNull();
});
