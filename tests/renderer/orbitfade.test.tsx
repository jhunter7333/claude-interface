// @vitest-environment happy-dom
import { test, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/preact';
import { Orbit } from '../../src/renderer/components/Orbit';
import type { Session } from '../../src/shared/types';
import { P2 } from './p2';
afterEach(cleanup);

const mk = (id: string, x: Partial<Session> = {}): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: id, state: 'work', askKind: null, since: 0, status: '', phase: null,
  questions: [], waitsOn: null, branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2, ...x,
});

test('an ended session fades out of the orbit instead of vanishing (owner 10 Dec)', async () => {
  const r = render(<Orbit sessions={[mk('Alpha'), mk('Beta')]} panelW={0} bottomH={0} onOpen={() => {}} />);
  r.rerender(<Orbit sessions={[mk('Alpha'), mk('Beta', { ended: true })]} panelW={0} bottomH={0} onOpen={() => {}} />);
  const beta = () => Array.from(r.container.querySelectorAll('.anode')).find(n => n.textContent?.includes('Beta'));
  expect(beta()?.classList.contains('gone')).toBe(true);
  await new Promise(res => setTimeout(res, 900));
  expect(beta()).toBeUndefined();
});
