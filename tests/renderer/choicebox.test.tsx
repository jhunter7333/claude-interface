// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/preact';
import { ChoiceBox } from '../../src/renderer/components/ChoiceBox';
import type { Choice } from '../../src/shared/types';

afterEach(cleanup);
const BOX: Choice = { at: 0, questions: [
  { question: 'Which colour?', header: 'Colour', multi: false, options: [{ label: 'Red', description: 'Warm' }, { label: 'Blue', description: 'Cool' }] },
  { question: 'Which toppings?', header: 'Toppings', multi: true, options: [{ label: 'Cheese', description: '' }, { label: 'Olives', description: '' }] },
] };

test('the question box shows on the card: one pick for single choice, ticks for tick-several, then Send answers (owner 7 Dec)', async () => {
  const onAct = vi.fn(async () => ({ ok: true }));
  const { getByText, getByRole, container } = render(<ChoiceBox id="s1" choice={BOX} owned onAct={onAct} />);
  expect(getByText('Which colour?')).toBeTruthy();
  expect(getByText('Warm')).toBeTruthy();
  const send = getByRole('button', { name: 'Send answers' }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.click(getByText('Red')); fireEvent.click(getByText('Blue')); // single choice: the second pick replaces the first
  fireEvent.click(getByText('Cheese')); fireEvent.click(getByText('Olives')); fireEvent.click(getByText('Cheese')); // ticks toggle
  expect(container.querySelectorAll('[aria-checked="true"]')).toHaveLength(2);
  fireEvent.click(send);
  expect(onAct).toHaveBeenCalledWith({ type: 'choose', id: 's1', answers: [{ picks: [1] }, { picks: [1] }] });
});

test('your own words replace a pick on a single-choice question', () => {
  const onAct = vi.fn(async () => ({ ok: true }));
  const one: Choice = { at: 0, questions: [BOX.questions[0]] };
  const { getByText, getByPlaceholderText, getByRole } = render(<ChoiceBox id="s1" choice={one} owned onAct={onAct} />);
  fireEvent.click(getByText('Red'));
  fireEvent.input(getByPlaceholderText('or type your own answer…'), { target: { value: 'Green' } });
  fireEvent.click(getByRole('button', { name: 'Send answers' }));
  expect(onAct).toHaveBeenCalledWith({ type: 'choose', id: 's1', answers: [{ picks: [], text: 'Green' }] });
});

test('a refusal says why in plain words; a Ghostty session is read-only and says where to answer', async () => {
  const onAct = vi.fn(async () => ({ ok: false, reason: 'Not submitted: finish it in the Terminal tab' }));
  const one: Choice = { at: 0, questions: [BOX.questions[0]] };
  const r = render(<ChoiceBox id="s1" choice={one} owned onAct={onAct} />);
  fireEvent.click(r.getByText('Red'));
  fireEvent.click(r.getByRole('button', { name: 'Send answers' }));
  await waitFor(() => expect(r.getByText('Not sent: Not submitted: finish it in the Terminal tab')).toBeTruthy());
  cleanup();
  const g = render(<ChoiceBox id="s1" choice={one} owned={false} onAct={onAct} />);
  expect(g.queryByRole('button', { name: 'Send answers' })).toBeNull();
  expect(g.getByText('Answer it in Ghostty.')).toBeTruthy();
});
