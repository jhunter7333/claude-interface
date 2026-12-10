// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import { DecisionsDrawer } from '../../src/renderer/components/DecisionsDrawer';
import type { DecisionsSnapshot, DecisionView } from '../../src/shared/types';

afterEach(() => { cleanup(); vi.useRealTimers(); });
const NOW = 1_800_000_000_000;
const H = 3_600_000;
const v = (id: string, o: Partial<DecisionView> = {}): DecisionView => ({
  id, topic: 'menus', question: `Question ${id}?`, recommend: 'Unticked card', options: ['Unticked card (Shown, but not confirmed)', 'Ticked card (Shown as a confirmed partner)', 'Leave it out'],
  action: 'went-ahead', lasting: true, why: `Why ${id}`, undo: `Undo ${id}`, askedBy: ['Partners ticks'], askedAt: NOW - 3 * H, repo: 'Milkcrate', ...o,
});
const data = (items: DecisionView[]): DecisionsSnapshot => ({
  counts: { open: items.length, wentAhead: items.filter(i => i.action === 'went-ahead').length, skipped: items.filter(i => i.action === 'skipped').length, stale: 0, oldestAt: NOW - 3 * H },
  items, answeredToday: { count: 4, rules: 2 },
});
const SKIP = v('id4', { action: 'skipped', recommend: 'Daily, creators only', options: ['Daily, creators only (Fresh, a bit more spend)', 'Every 2 days'], question: 'Resync TikTok daily?' });
const mount = (items: DecisionView[], over: Partial<Parameters<typeof DecisionsDrawer>[0]> = {}) => {
  const onAnswer = vi.fn(), onOpenSession = vi.fn();
  const r = render(<DecisionsDrawer data={data(items)} now={NOW} onAnswer={onAnswer} onOpenSession={onOpenSession} onClose={() => {}} {...over} />);
  return { ...r, onAnswer, onOpenSession };
};
const labels = (c: Element) => Array.from(c.querySelectorAll('.lbl')).map(e => e.textContent);

test('owner 10 Dec: the drawer groups went ahead, then skipped', () => {
  const { container } = mount([SKIP, v('a'), v('b')]);
  const ls = labels(container).filter(t => /Went ahead|Skipped/.test(t ?? ''));
  expect(ls).toEqual(['Went ahead · 2', 'Skipped · 1 · waiting on you']);
  expect(Array.from(container.querySelectorAll('.q')).map(e => e.textContent)).toEqual(['Question a?', 'Question b?', 'Resync TikTok daily?']);
  expect(container.textContent).not.toMatch(/Blocking/i);
  expect(container.textContent).toContain('Answered today · 4 · 2 became rules');
});

test('owner 10 Dec: clicking an option answers with it', () => {
  vi.useFakeTimers();
  const { container, getByText, onAnswer } = mount([SKIP]);
  fireEvent.click(container.querySelector('.ti')!);
  fireEvent.click(getByText('Daily, creators only'));
  expect(onAnswer).not.toHaveBeenCalled();
  expect(container.querySelector('.ti')).toBeNull(); // the item leaves at once
  expect(container.querySelector('.undo')).not.toBeNull();
  vi.advanceTimersByTime(5000);
  expect(onAnswer).toHaveBeenCalledWith('id4', { text: 'Daily, creators only', rule: true, undo: false });
});

test('owner 10 Dec: the Undo strip cancels the send', () => {
  vi.useFakeTimers();
  const { container, getByText, onAnswer } = mount([SKIP]);
  fireEvent.click(container.querySelector('.ti')!);
  fireEvent.click(getByText('Every 2 days'));
  fireEvent.click(container.querySelector('.undo .key')!);
  vi.advanceTimersByTime(6000);
  expect(onAnswer).not.toHaveBeenCalled();
  expect(container.querySelector('.ti')).not.toBeNull();
});

test('owner 10 Dec: on a went-ahead item, picking another option undoes and does that', () => {
  vi.useFakeTimers();
  const { container, getByText, onAnswer } = mount([v('a')]);
  fireEvent.click(container.querySelector('.ti')!);
  fireEvent.click(getByText('Ticked card'));
  vi.advanceTimersByTime(5000);
  expect(onAnswer).toHaveBeenCalledWith('a', expect.objectContaining({ text: 'Ticked card', undo: true }));
});

test('owner 10 Dec: Keep, Undo and write-your-own on a went-ahead item', () => {
  vi.useFakeTimers();
  const open = () => { const m = mount([v('a')]); fireEvent.click(m.container.querySelector('.ti')!); return m; };
  let m = open();
  fireEvent.click(m.container.querySelector('.foot .ok')!); vi.advanceTimersByTime(5000);
  expect(m.onAnswer).toHaveBeenLastCalledWith('a', expect.objectContaining({ text: 'yes, keep it', undo: false })); cleanup();
  m = open();
  fireEvent.click(m.getByText('Undo')); vi.advanceTimersByTime(5000);
  expect(m.onAnswer).toHaveBeenLastCalledWith('a', expect.objectContaining({ text: 'undo it', undo: true })); cleanup();
  m = open();
  const box = m.container.querySelector('textarea')!;
  fireEvent.input(box, { target: { value: 'keep it but log each one' } });
  fireEvent.keyDown(box, { key: 'Enter' }); vi.advanceTimersByTime(5000);
  expect(m.onAnswer).toHaveBeenLastCalledWith('a', expect.objectContaining({ text: 'keep it but log each one', undo: false })); cleanup();
  m = open();
  fireEvent.input(m.container.querySelector('textarea')!, { target: { value: 'via the button' } });
  fireEvent.click(m.getByText('Send')); vi.advanceTimersByTime(5000);
  expect(m.onAnswer).toHaveBeenLastCalledWith('a', expect.objectContaining({ text: 'via the button' }));
});

test('owner 10 Dec: write-your-own on a skipped item sends the typed answer', () => {
  vi.useFakeTimers();
  const { container, onAnswer, getByText } = mount([SKIP]);
  fireEvent.click(container.querySelector('.ti')!);
  expect(container.querySelector('.foot .ok')).toBeNull(); // no Keep on a skipped item
  fireEvent.input(container.querySelector('textarea')!, { target: { value: 'weekly for now' } });
  fireEvent.click(getByText('Send')); vi.advanceTimersByTime(5000);
  expect(onAnswer).toHaveBeenCalledWith('id4', { text: 'weekly for now', rule: true, undo: false });
});

test('owner 10 Dec: Make it a rule follows lasting and can be switched', () => {
  vi.useFakeTimers();
  const run = (lasting: boolean, untick: boolean) => {
    const m = mount([v('a', { lasting })]);
    fireEvent.click(m.container.querySelector('.ti')!);
    const rule = m.container.querySelector('.rule')!;
    expect(rule.getAttribute('aria-pressed')).toBe(String(lasting));
    if (untick) fireEvent.click(rule);
    fireEvent.click(m.container.querySelector('.foot .ok')!); vi.advanceTimersByTime(5000);
    const rv = (m.onAnswer.mock.calls[0][1] as { rule: boolean }).rule; cleanup(); return rv;
  };
  expect(run(true, false)).toBe(true);
  expect(run(true, true)).toBe(false);
  expect(run(false, false)).toBe(false);
});

test('owner 10 Dec: clicking a question opens it in place, one at a time', () => {
  const { container } = mount([v('a'), v('b')]);
  const rows = () => Array.from(container.querySelectorAll('.ti')) as HTMLElement[];
  fireEvent.click(rows()[0]);
  expect(container.textContent).toContain('Why a');
  expect(container.textContent).toContain('DID THIS'.toLowerCase());
  expect(container.textContent).toContain('Asked by');
  fireEvent.click(rows()[1]);
  expect(container.textContent).not.toContain('Why a');
  expect(container.textContent).toContain('Why b');
  fireEvent.click(rows()[1]);
  expect(container.textContent).not.toContain('Why b');
  fireEvent.click(rows()[1]);
  expect(container.textContent).toContain('Why b');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(container.textContent).not.toContain('Why b');
});

test('owner 10 Dec: the options show their tags', () => {
  const { container } = mount([v('a'), SKIP]);
  const rows = () => Array.from(container.querySelectorAll('.ti')) as HTMLElement[];
  fireEvent.click(rows()[0]);
  expect(container.querySelector('.ch button.did em')?.textContent?.toLowerCase()).toBe('did this');
  expect(container.querySelector('.ch small')?.textContent).toBe('Shown, but not confirmed');
  fireEvent.click(rows()[1]);
  expect(container.querySelector('.ch em')?.textContent?.toLowerCase()).toBe('recommended');
  expect(container.querySelector('.ch button.did')).toBeNull();
});

test('owner 10 Dec: a row has a quick Keep (went ahead) or Accept (skipped)', () => {
  vi.useFakeTimers();
  const { container, onAnswer } = mount([v('a'), SKIP]);
  fireEvent.click(container.querySelectorAll('.acts button')[1]);
  vi.advanceTimersByTime(5000);
  expect(onAnswer).toHaveBeenCalledWith('id4', { text: 'Daily, creators only', rule: true, undo: false });
  expect(container.querySelector('.ti.open')).toBeNull();
});

test('owner 10 Dec: closing the drawer sends what was still waiting out its 5 seconds', () => {
  vi.useFakeTimers();
  const { container, getByText, onAnswer, unmount } = mount([SKIP]);
  fireEvent.click(container.querySelector('.ti')!);
  fireEvent.click(getByText('Every 2 days'));
  unmount();
  vi.advanceTimersByTime(100); // effect clean-ups run on a timer
  expect(onAnswer).toHaveBeenCalledWith('id4', expect.objectContaining({ text: 'Every 2 days' }));
});

test('owner 10 Dec: Talk them through opens the Decisions session', () => {
  const { getByText, onOpenSession } = mount([v('a')]);
  fireEvent.click(getByText('Talk them through'));
  expect(onOpenSession).toHaveBeenCalledOnce();
});

test('owner 10 Dec: items are numbered in display order, went ahead then skipped', () => {
  const { container } = mount([SKIP, v('a'), v('b')]);
  expect(Array.from(container.querySelectorAll('.num')).map(e => e.textContent)).toEqual(['1', '2', '3']);
  expect(Array.from(container.querySelectorAll('.q')).map(e => e.textContent)).toEqual(['Question a?', 'Question b?', 'Resync TikTok daily?']);
});

test('owner 10 Dec: an answer that lost the race shows a short notice', async () => {
  vi.useFakeTimers();
  const { container, getByText, findByText } = mount([SKIP], { onAnswer: vi.fn(async () => ({ ok: false, reason: 'gone' })) });
  fireEvent.click(container.querySelector('.ti')!);
  fireEvent.click(getByText('Every 2 days'));
  await vi.advanceTimersByTimeAsync(5000);
  expect(await findByText('Someone answered first.')).toBeTruthy();
});

test('owner 10 Dec: the open row is not remounted when the list refreshes', () => {
  const { container, rerender } = mount([v('a'), v('b')]);
  fireEvent.click(container.querySelector('.ti')!);
  const row = container.querySelector('.ti.open')!;
  rerender(<DecisionsDrawer data={data([v('a'), v('b'), v('c')])} now={NOW + 1000} onAnswer={() => {}} onOpenSession={() => {}} onClose={() => {}} />);
  expect(container.querySelector('.ti.open')).toBe(row);
});

test('owner 10 Dec: items show whether the asking session is closed or idle', () => {
  const closed = v('a', { askers: [{ name: 'Partners ticks', state: 'closed' }] });
  const idle = v('b', { askers: [{ name: 'Partners ticks', state: 'idle' }] });
  const live = v('c', { askers: [{ name: 'Partners ticks', state: 'working' }] });
  const { container } = mount([closed, idle, live]);
  const t = Array.from(container.querySelectorAll('.when')).map(e => e.textContent ?? '');
  expect(t[0]).toContain("session closed — it won't act on this");
  expect(t[1]).toContain('idle — will be nudged');
  expect(t[2]).not.toMatch(/closed|nudged/);
});

test('owner 10 Dec: undoing a went-ahead item whose session is closed asks first', () => {
  vi.useFakeTimers();
  const { container, getByText, onAnswer } = mount([v('a', { askers: [{ name: 'Partners ticks', state: 'closed' }] })]);
  fireEvent.click(container.querySelector('.ti')!);
  fireEvent.click(getByText('Ticked card'));
  expect(container.querySelector('.undo')).toBeNull();
  expect(container.textContent).toContain('The session that did this is closed; nothing will undo it. Send anyway?');
  fireEvent.click(getByText('Send anyway'));
  vi.advanceTimersByTime(5000);
  expect(onAnswer).toHaveBeenCalledWith('a', { text: 'Ticked card', rule: true, undo: true });
});

test('owner 10 Dec: when the did option is not among the options, picking one is not an undo', () => {
  vi.useFakeTimers();
  const { container, getByText, onAnswer } = mount([v('a', { recommend: 'Something else', options: ['Weekly', 'Monthly'] })]);
  fireEvent.click(container.querySelector('.ti')!);
  fireEvent.click(getByText('Weekly'));
  vi.advanceTimersByTime(5000);
  expect(onAnswer).toHaveBeenCalledWith('a', { text: 'Weekly', rule: true, undo: false });
});
