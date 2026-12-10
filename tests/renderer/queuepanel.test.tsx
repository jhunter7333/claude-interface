// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import { QueuePanel } from '../../src/renderer/components/QueuePanel';
import type { QueueView } from '../../src/main/queues';
afterEach(cleanup);

const NOW = 10_000_000;
const sess = [{ id: 's1', name: 'DOOR2' }, { id: 's2', name: 'OTHERS' }] as any[];
const live: QueueView = { name: 'live', slots: 1, paused: false, blocks: [],
  holders: [{ id: 'h', label: 'signup batch 12', sessionId: 's1', since: NOW - 300_000, estMs: 600_000, long: false }],
  waiting: [{ id: 'w', label: 'speed run', sessionId: 's2', since: NOW - 60_000, place: 1, etaMs: 300_000 }, { id: 'w2', label: 'journey', sessionId: null, since: NOW, place: 2 }] };

test('each busy queue is a lane: holder with its time and estimate bar, waiters numbered with their turn', () => {
  const { container } = render(<QueuePanel queues={[live]} sessions={sess} now={NOW} onOpen={() => {}} onAct={() => {}} />);
  const lane = container.querySelector('.qlane')!;
  expect(lane.querySelector('.qname')!.textContent).toBe('live');
  expect(lane.querySelector('.qhold')!.textContent).toMatch(/DOOR2.*5m.*signup batch 12/);
  expect((lane.querySelector('.qbar i') as HTMLElement).style.width).toBe('50%');
  expect(lane.querySelector('.qwait')!.textContent).toMatch(/1.*OTHERS.*speed run.*~5 min/);
});

test('Up, cancel and Pause go to the keeper; clicking a row opens the session', () => {
  const onAct = vi.fn(), onOpen = vi.fn();
  const { getByTitle, getAllByTitle, container } = render(<QueuePanel queues={[live]} sessions={sess} now={NOW} onOpen={onOpen} onAct={onAct} />);
  fireEvent.click(getByTitle('Move up one place'));
  fireEvent.click(getAllByTitle('Take it out of the line')[0]);
  fireEvent.click(getByTitle('Pause live: nobody new gets a turn'));
  expect(onAct.mock.calls.map(c => c[0])).toEqual([{ type: 'queueMove', id: 'w2' }, { type: 'queueCancel', id: 'w' }, { type: 'queuePause', queue: 'live', on: true }]);
  fireEvent.click(container.querySelector('.qhold')!);
  expect(onOpen).toHaveBeenCalledWith(sess[0]);
});

test('a long hold is flagged; a paused queue says so and offers Resume', () => {
  const q = { ...live, paused: true, holders: [{ ...live.holders[0], long: true }] };
  const { container, getByTitle } = render(<QueuePanel queues={[q]} sessions={sess} now={NOW} onOpen={() => {}} onAct={() => {}} />);
  expect(container.querySelector('.qhold')!.classList.contains('long')).toBe(true);
  expect(container.querySelector('.qlane')!.textContent).toMatch(/paused/);
  expect(getByTitle('Resume live')).toBeTruthy();
});

test('the heavy lock held outside the queue shows in the tests lane, dimmed', () => {
  const lock = { holder: { sessionId: 's2', label: 'speedlab tlock: x pest', since: NOW - 120_000 }, waiting: [{ sessionId: 's1', label: 'composer test', since: NOW - 30_000 }], pushes: [] };
  const { container } = render(<QueuePanel queues={[]} lock={lock} sessions={sess} now={NOW} onOpen={() => {}} onAct={() => {}} />);
  const lane = container.querySelector('.qlane')!;
  expect(lane.querySelector('.qname')!.textContent).toBe('tests');
  expect(lane.querySelector('.qhold.outside')!.textContent).toMatch(/OTHERS.*outside the queue/);
  expect(lane.querySelector('.qwait.outside')!.textContent).toMatch(/DOOR2.*composer test/);
});

test('nothing queued: says so, and how sessions join', () => {
  const { container } = render(<QueuePanel queues={[]} sessions={sess} now={NOW} onOpen={() => {}} onAct={() => {}} />);
  expect(container.textContent).toMatch(/All queues are free/);
  expect(container.textContent).toMatch(/dq run/);
});
