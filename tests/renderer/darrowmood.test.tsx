// @vitest-environment happy-dom
import { test, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/preact';
import { moodOf, speakMs } from '../../src/renderer/darrow';
import { Words } from '../../src/renderer/components/Words';

afterEach(cleanup);

test('the orb thinks while he works on an answer, speaks for as long as his voice plays, then rests (owner 7 Dec)', () => {
  const said = 'Two sessions need you and one is working.';
  expect(moodOf({ busy: true, talking: false, saidAt: 0, sayMs: 0 }, 1000)).toBe('thinking');
  // Spoken: speaking until the voice says it has ended, however long that takes.
  expect(moodOf({ busy: false, talking: true, saidAt: 1000, sayMs: 3000 }, 9000)).toBe('speaking');
  expect(moodOf({ busy: false, talking: false, saidAt: 1000, sayMs: 3000 }, 9000)).toBe('idle');
  // Written only: speaking while the words come in.
  expect(moodOf({ busy: false, talking: false, saidAt: 1000, sayMs: speakMs(said) }, 1000 + speakMs(said) - 10)).toBe('speaking');
  expect(moodOf({ busy: false, talking: false, saidAt: 1000, sayMs: speakMs(said) }, 1000 + speakMs(said) + 1)).toBe('idle');
});

test('written words come in at double the old pace; spoken words spread across the length of the voice (owner 7 Dec)', () => {
  const { container } = render(<Words text="Nothing needs you right now." />);
  const delays = () => (Array.from(container.querySelectorAll('.dw')) as HTMLElement[]).map(x => x.style.animationDelay);
  expect((Array.from(container.querySelectorAll('.dw')) as HTMLElement[]).map(x => x.textContent?.trim())).toEqual(['Nothing', 'needs', 'you', 'right', 'now.']);
  expect(delays()).toEqual(['0ms', '165ms', '330ms', '495ms', '660ms']);
  cleanup();
  const r = render(<Words text="one two three four" ms={2000} />);
  expect((Array.from(r.container.querySelectorAll('.dw')) as HTMLElement[]).map(x => x.style.animationDelay)).toEqual(['0ms', '500ms', '1000ms', '1500ms']);
});
