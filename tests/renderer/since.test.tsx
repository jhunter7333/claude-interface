// @vitest-environment happy-dom
import { test, expect } from 'vitest';
import { render } from '@testing-library/preact';
import type { BoardSnapshot, Session } from '../../src/shared/types';
import { P2 } from './p2';

const { Board } = await import('../../src/renderer/app');
const mk = (looked: Session['looked']): Session => ({
  id: 'a', name: 'Client corrections', kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: 'a',
  state: 'work', askKind: null, since: 0, status: 's', phase: null, questions: [], waitsOn: null,
  branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2, looked,
});
const snap = (s: Session): BoardSnapshot => ({ sessions: [s], limits: { fiveHour: null, sevenDay: null }, at: Date.now() });

test('Since you looked is gone from the cards (owner 10 Dec: not used), even when there is something to show', () => {
  const { container } = render(<Board snapshot={snap(mk({ text: '2 tasks done · now waiting on acme-repo-29', at: Date.now() - 40 * 60_000 }))} initialExpanded={[]} onUi={() => {}} />);
  expect(container.querySelector('.looked')).toBeNull();
  expect(container.textContent).not.toContain('Since you looked');
});

test('nothing changed: no strip', () => {
  const { container } = render(<Board snapshot={snap(mk(null))} initialExpanded={[]} onUi={() => {}} />);
  expect(container.querySelector('.looked')).toBeNull();
});
