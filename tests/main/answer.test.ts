import { test, expect } from 'vitest';
import { answerKeys, answerProblem } from '../../src/main/answer';
import type { ChoiceQuestion } from '../../src/shared/types';

const one = (multi = false, n = 3): ChoiceQuestion => ({ question: 'Q?', header: 'H', multi, options: Array.from({ length: n }, (_, i) => ({ label: `O${i + 1}`, description: '' })) });

// The keys were checked against Claude Code's real box on a throwaway session (7 Dec).
test('a lone single-choice question: its number submits at once', () => {
  expect(answerKeys([one()], [{ picks: [1] }])).toEqual([{ key: '2' }]);
});

test('single then tick-several: number, ticks, Tab, then 1 on the review step', () => {
  expect(answerKeys([one(), one(true)], [{ picks: [1] }, { picks: [0, 2] }])).toEqual([{ key: '2' }, { key: '1' }, { key: '3' }, { key: 'Tab' }, { review: true }, { key: '1' }]);
});

test('a lone tick-several question still has the review step', () => {
  expect(answerKeys([one(true)], [{ picks: [0] }])).toEqual([{ key: '1' }, { key: 'Tab' }, { review: true }, { key: '1' }]);
});

test('your own words on a single-choice question: the "Type something" number, the text, Enter', () => {
  expect(answerKeys([one(false, 2)], [{ picks: [], text: 'Medium please' }])).toEqual([{ key: '3' }, { text: 'Medium please' }, { key: 'Enter' }]);
});

test('an answer is needed for every question, one pick for single choice, own words only on single choice', () => {
  expect(answerProblem([one()], [{ picks: [] }])).toBe('Answer every question first');
  expect(answerProblem([one()], [{ picks: [0, 1] }])).toBe('Pick one answer for "Q?"');
  expect(answerProblem([one(true)], [{ picks: [], text: 'x' }])).toBe('Answer every question first');
  expect(answerProblem([one(), one(true)], [{ picks: [0] }])).toBe('Answer every question first');
  expect(answerProblem([one()], [{ picks: [5] }])).toBe('Answer every question first');
  expect(answerProblem([one(), one(true)], [{ picks: [0] }, { picks: [1] }])).toBe('');
});
