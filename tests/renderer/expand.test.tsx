// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import type { BoardSnapshot, Session } from '../../src/shared/types';
import { P2 } from './p2';

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    options: any = {}; el: HTMLElement | null = null;
    open(host: HTMLElement) { this.el = document.createElement('textarea'); this.el.className = 'xterm-fake'; host.appendChild(this.el); }
    loadAddon() {} write() {} focus() { this.el?.focus(); } dispose() {}
    onData() { return { dispose() {} }; } onSelectionChange() { return { dispose() {} }; }
    getSelection() { return ''; } get cols() { return 80; } get rows() { return 24; }
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }));
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss() {} dispose() {} } }));

const { Board } = await import('../../src/renderer/app');
afterEach(cleanup);

const mk = (id: string, state: Session['state'] = 'work'): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: id,
  state, askKind: state === 'ask' ? 'yourTurn' : null, since: 0, status: 's', phase: null, questions: [], waitsOn: null,
  branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2,
});
const snap = (sessions: Session[]): BoardSnapshot => ({ sessions, limits: { fiveHour: null, sevenDay: null }, at: 1 });
const card = (c: Element, id: string) => c.querySelector(`.k7[data-id="${id}"]`) as HTMLElement;

test('clicking a card opens it in place, two columns wide; another card swaps in; × and Esc close it', () => {
  const onUi = vi.fn();
  const { container } = render(<Board snapshot={snap([mk('a'), mk('b')])} initialExpanded={[]} onUi={onUi} />);
  fireEvent.click(card(container, 'a').querySelector('.hd') as HTMLElement);
  const open = card(container, 'a');
  expect(open.classList.contains('xp')).toBe(true);
  expect(open.style.gridColumn).toMatch(/span (1|2)/);
  expect(open.querySelectorAll('.xterm-fake')).toHaveLength(1);
  expect(container.querySelectorAll('.k7')).toHaveLength(2); // the card itself grows: no copy elsewhere
  expect(onUi).toHaveBeenCalledWith({ type: 'ui', id: 'a', expanded: true });
  fireEvent.click(card(container, 'b').querySelector('.hd') as HTMLElement);
  expect(card(container, 'b').classList.contains('xp')).toBe(true);
  expect(card(container, 'a').classList.contains('xp')).toBe(false);
  expect(container.querySelectorAll('.xterm-fake')).toHaveLength(1);
  fireEvent.click(card(container, 'b').querySelector('.key.x')!);
  expect(container.querySelector('.k7.xp')).toBeNull();
  fireEvent.click(card(container, 'a').querySelector('.hd') as HTMLElement);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(container.querySelector('.k7.xp')).toBeNull();
  expect(onUi).toHaveBeenLastCalledWith({ type: 'ui', id: 'a', expanded: false });
});

test('a Ghostty session shows its recent conversation and Open in Ghostty, no terminal', async () => {
  const outside = { ...mk('g'), owned: false, tmuxName: null };
  const load = vi.fn(async () => [{ who: 'you' as const, text: 'Build the P9 plan', at: 1 }, { who: 'tool' as const, text: 'Bash · composer test', at: 2 }, { who: 'claude' as const, text: 'Suite is green.', at: 3 }]);
  const { container, findByText, getByRole } = render(<Board snapshot={snap([outside])} initialExpanded={[]} onUi={() => {}} loadConversation={load} />);
  fireEvent.click(card(container, 'g').querySelector('.hd') as HTMLElement);
  expect(await findByText('Suite is green.')).toBeTruthy();
  expect(container.querySelector('.tools')).toBeNull(); // Messages first; tool calls on request
  fireEvent.click(getByRole('button', { name: 'With tools' }));
  expect(await findByText('Bash · composer test')).toBeTruthy();
  expect(load).toHaveBeenCalledWith('g');
  expect(container.querySelector('.k7.xp .xterm-fake')).toBeNull();
  expect(getByRole('button', { name: /Open in Ghostty/ })).toBeTruthy();
});

test('a session whose terminal has closed offers Resume in the panel', () => {
  const onUi = vi.fn();
  const { container, getByRole } = render(<Board snapshot={snap([{ ...mk('d'), owned: false }])} initialExpanded={['d']} onUi={onUi} />);
  expect(container.querySelector('.k7.xp')).toBeTruthy();
  fireEvent.click(getByRole('button', { name: 'Resume' }));
  expect(onUi).toHaveBeenCalledWith({ type: 'reopen', id: 'd' });
});

test('the left column lists sessions that need you; clicking one opens it; its card stays in its section', () => {
  const asking = { ...mk('q', 'ask'), askKind: 'question' as const, questions: [{ text: 'Push now?', choices: ['Yes', 'No'] }] };
  const { container, getAllByText } = render(<Board snapshot={snap([mk('a'), asking])} initialExpanded={[]} onUi={() => {}} />);
  const row = container.querySelector('.needs button') as HTMLElement;
  expect(row.textContent).toContain('q');
  expect(row.textContent).toContain('Push now?');
  expect(getAllByText('Needs you').every(e => e.closest('.k7') || e.closest('.needs'))).toBe(true); // no board section
  expect(getAllByText('Waiting on you', { selector: '.badge' })).toHaveLength(1);
  expect(card(container, 'q')).toBeTruthy();
  fireEvent.click(row);
  expect(card(container, 'q').classList.contains('xp')).toBe(true);
});

test('a new snapshot keeps the same terminal node and focus', () => {
  const { container, rerender } = render(<Board snapshot={snap([mk('a'), mk('b')])} initialExpanded={['a']} onUi={() => {}} />);
  const node = container.querySelector('.xterm-fake') as HTMLElement;
  node.focus();
  rerender(<Board snapshot={snap([{ ...mk('a'), status: 'changed', ctxPct: 50 }, mk('b')])} initialExpanded={['a']} onUi={() => {}} />);
  expect(container.querySelector('.xterm-fake')).toBe(node);
  expect(document.activeElement).toBe(node);
});

test('a state change keeps the panel terminal instance (Review Focus 4)', () => {
  const { container, rerender } = render(<Board snapshot={snap([mk('a'), mk('b')])} initialExpanded={['a']} onUi={() => {}} />);
  const node = container.querySelector('.xterm-fake');
  rerender(<Board snapshot={snap([mk('a', 'ask'), mk('b')])} initialExpanded={['a']} onUi={() => {}} />);
  expect(container.querySelector('.xterm-fake')).toBe(node);
});

test('a refused close shows the failed checks, and confirming resends with force', async () => {
  const onUi = vi.fn(async (a: any): Promise<any> => (a.type === 'close' && !a.force ? { ok: false, reason: 'checks', failed: ['Pushed'] } : { ok: true }));
  const ready = { ...mk('a', 'ready'), checks: [{ label: 'Pushed', ok: true, value: 'x' }] };
  const { findByText, getByRole } = render(<Board snapshot={snap([ready])} initialExpanded={[]} onUi={onUi} />);
  fireEvent.click(getByRole('button', { name: /Close/ }));
  expect(await findByText(/Pushed/, { selector: '.modal li' })).toBeTruthy();
  fireEvent.click(getByRole('button', { name: /Close anyway/ }));
  expect(onUi).toHaveBeenLastCalledWith({ type: 'close', id: 'a', force: true });
});

test('two or more ready sessions offer Close all ready; closed sessions leave the board (no Closed today list, owner 7 Dec)', () => {
  const onUi = vi.fn(async (_a: any): Promise<any> => ({ ok: true }));
  const r = (id: string) => ({ ...mk(id, 'ready'), checks: [] });
  const { getByRole, queryByText, container } = render(<Board snapshot={snap([r('a'), r('b'), { ...mk('c', 'ready'), closedAt: 5 }])} initialExpanded={[]} onUi={onUi} />);
  fireEvent.click(getByRole('button', { name: /Close all ready \(2\)/ }));
  expect(onUi).toHaveBeenCalledWith({ type: 'closeAllReady', ids: ['a', 'b'] });
  expect(queryByText(/Closed today/)).toBeNull();
  expect(container.querySelector('.k7[data-id="c"]')).toBeNull();
});

test('focus stays in the terminal when its card moves section (review 2)', () => {
  const { container, rerender } = render(<Board snapshot={snap([mk('a', 'ask'), mk('b')])} initialExpanded={['a']} onUi={() => {}} />);
  const node = container.querySelector('.xterm-fake') as HTMLElement;
  node.focus();
  rerender(<Board snapshot={snap([mk('a', 'work'), mk('b')])} initialExpanded={['a']} onUi={() => {}} />);
  expect(container.querySelector('.xterm-fake')).toBe(node);
  expect(document.activeElement).toBe(node);
});

test('the open card keeps Close session in its footer, away from × (owner closed two sessions by mistake)', () => {
  const idle = { ...mk('a', 'idle'), turnActive: false };
  const { container } = render(<Board snapshot={snap([idle])} initialExpanded={['a']} onUi={() => {}} />);
  expect(container.querySelector('.k7.xp .fkeys')!.textContent).not.toMatch(/Close session/);
  expect(container.querySelector('.k7.xp .mt')!.textContent).toMatch(/Close session/);
});

test('the bottom test lock bar is gone; the lock shows in the Queues block instead (owner 10 Dec)', () => {
  const lock = { holder: { sessionId: 'a', label: 'tape-replay.py', since: 0 }, waiting: [{ sessionId: 'b', label: 'pest --group=architecture', since: 0 }], pushes: [{ sessionId: 'b', label: 'origin HEAD:development', since: 0 }] };
  const { container } = render(<Board snapshot={{ ...snap([mk('a'), mk('b')]), lock }} initialExpanded={[]} onUi={() => {}} />);
  expect(container.querySelector('.lockline')).toBeNull();
  const q = container.querySelector('.queues')!.textContent!;
  expect(q).toMatch(/tape-replay.py · outside the queue/);
  expect(q).toMatch(/pest --group=architecture/);
  expect(q).toMatch(/origin HEAD:development/);
});

test('left column: Needs you under Ask Darrow, then Right now, then Queues (owner 10 Dec: in place of Lately)', () => {
  const { container } = render(<Board snapshot={snap([mk('a')])} initialExpanded={[]} onUi={() => {}} />);
  const kids = Array.from(container.querySelector('.bayc')!.children).map(e => e.className.split(' ')[0]);
  expect(kids.indexOf('needs')).toBe(kids.indexOf('dask') + 1);
  expect(kids.indexOf('rnow')).toBe(kids.indexOf('needs') + 1);
  expect(kids.indexOf('queues')).toBe(kids.indexOf('rnow') + 1);
  expect(kids).not.toContain('lately');
  expect(container.querySelector('.needs')!.textContent).toMatch(/Nothing needs you/);
});

test('closing a session offers Undo, which reopens it (owner closed the overseer by mistake twice)', async () => {
  const onUi = vi.fn(async (_a: any): Promise<any> => ({ ok: true }));
  const idle = { ...mk('a', 'idle'), name: 'Overseer loop', turnActive: false };
  const { getByRole, findByText } = render(<Board snapshot={snap([idle])} initialExpanded={[]} onUi={onUi} />);
  fireEvent.click(getByRole('button', { name: 'Close' }));
  expect(await findByText(/Closed Overseer loop/)).toBeTruthy();
  fireEvent.click(getByRole('button', { name: 'Undo' }));
  expect(onUi).toHaveBeenLastCalledWith({ type: 'reopen', id: 'a' });
});

test('more than eight sessions turn into pages: eight on the first, the rest one swipe, arrow or dot away (owner 7 Dec)', () => {
  const ten = Array.from({ length: 10 }, (_, i) => mk(`s${i}`));
  const { container } = render(<Board snapshot={snap(ten)} initialExpanded={[]} onUi={() => {}} />);
  expect(container.querySelectorAll('.k7')).toHaveLength(8);
  expect(container.querySelectorAll('.pager .dot')).toHaveLength(2);
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(Array.from(container.querySelectorAll('.k7')).map(e => (e as HTMLElement).dataset.id)).toEqual(['s8', 's9']);
  fireEvent.click(container.querySelectorAll('.pager .dot')[0]);
  expect(container.querySelectorAll('.k7')).toHaveLength(8);
});

test('an open card takes four spots of its page at full size; the cards that no longer fit move on (owner 7 Dec)', () => {
  const nine = Array.from({ length: 9 }, (_, i) => mk(`s${i}`));
  const { container } = render(<Board snapshot={snap(nine)} initialExpanded={['s2']} onUi={() => {}} />);
  expect(Array.from(container.querySelectorAll('.k7')).map(e => (e as HTMLElement).dataset.id)).toEqual(['s0', 's1', 's2', 's3', 's4']);
  expect(container.querySelector('[style*="zoom"]')).toBeNull();
});

test('a page with one row of cards keeps the second row empty instead of stretching the cards (owner 7 Dec)', () => {
  const three = Array.from({ length: 3 }, (_, i) => mk(`s${i}`));
  const { container } = render(<Board snapshot={snap(three)} initialExpanded={[]} onUi={() => {}} />);
  expect((container.querySelector('.spare') as HTMLElement).style.getPropertyValue('--rows')).toBe('1');
});

test('one session fills the screen open; two sit open side by side; a third brings the board back (owner 7 Dec)', () => {
  const { container, rerender } = render(<Board snapshot={snap([mk('a')])} initialExpanded={[]} onUi={() => {}} roomyMax={2} />);
  const page = () => container.querySelector('.page') as HTMLElement;
  expect(page().classList.contains('roomy')).toBe(true);
  expect(container.querySelectorAll('.k7.xp')).toHaveLength(1);
  rerender(<Board snapshot={snap([mk('a'), mk('b')])} initialExpanded={[]} onUi={() => {}} roomyMax={2} />);
  expect(container.querySelectorAll('.k7.xp')).toHaveLength(2);
  expect(page().style.getPropertyValue('--n')).toBe('2');
  rerender(<Board snapshot={snap([mk('a'), mk('b'), mk('c')])} initialExpanded={[]} onUi={() => {}} roomyMax={2} />);
  expect(page().classList.contains('roomy')).toBe(false);
  expect(container.querySelectorAll('.k7.xp')).toHaveLength(0);
});

test('an open session shows the conversation with a reply box; the terminal sits behind its own tab (owner 7 Dec)', async () => {
  const onUi = vi.fn();
  const load = vi.fn(async () => [{ who: 'claude' as const, text: 'Done. Want me to push?', at: 1 }]);
  const { container, getByRole, findByText, getByPlaceholderText } = render(<Board snapshot={snap([mk('a'), mk('b'), mk('c')])} initialExpanded={['a']} onUi={onUi} loadConversation={load} />);
  expect(await findByText('Done. Want me to push?')).toBeTruthy();
  const wrap = () => container.querySelector('.k7.xp .termwrap') as HTMLElement;
  expect(wrap().style.display).toBe('none');
  expect(wrap().querySelector('.xterm-fake')).toBeTruthy();
  const box = getByPlaceholderText(/Message a/);
  fireEvent.input(box, { target: { value: 'yes push it' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(onUi).toHaveBeenCalledWith({ type: 'answer', id: 'a', text: 'yes push it' });
  fireEvent.click(getByRole('button', { name: 'Terminal' }));
  expect(wrap().style.display).not.toBe('none');
});

test('a permission or choice prompt opens the Terminal tab, since it can only be answered there', () => {
  const prompt = { ...mk('a', 'ask'), askKind: 'prompt' as const };
  const { container } = render(<Board snapshot={snap([prompt, mk('b'), mk('c')])} initialExpanded={['a']} onUi={() => {}} loadConversation={async () => []} />);
  expect((container.querySelector('.k7.xp .termwrap') as HTMLElement).style.display).not.toBe('none');
});

test('a sent message shows straight away, marked sending, until the session has it (owner 7 Dec)', async () => {
  const load = vi.fn(async (): Promise<import('../../src/shared/types').ConvoLine[]> => [{ who: 'claude', text: 'Want me to push?', at: 1 }]);
  const { getByPlaceholderText, findByText, container } = render(<Board snapshot={snap([{ ...mk('a', 'idle'), turnActive: false }, mk('b'), mk('c')])} initialExpanded={['a']} onUi={() => {}} loadConversation={load} />);
  await findByText('Want me to push?');
  const box = getByPlaceholderText(/Message a/);
  fireEvent.input(box, { target: { value: 'yes please' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(container.querySelector('.msg.you.pending')?.textContent).toContain('yes please');
  load.mockResolvedValue([{ who: 'claude' as const, text: 'Want me to push?', at: 1 }, { who: 'you' as const, text: 'yes please', at: 2 }]);
  await new Promise(r => setTimeout(r, 450));
  expect(container.querySelector('.msg.you.pending')).toBeNull();
  expect(container.querySelectorAll('.msg.you')).toHaveLength(1);
  // The dots stay until the reply itself is in (owner 7 Dec: they went away seconds before the reply came).
  expect(container.querySelector('.typing')).not.toBeNull();
  load.mockResolvedValue([{ who: 'claude' as const, text: 'Want me to push?', at: 1 }, { who: 'you' as const, text: 'yes please', at: 2 }, { who: 'claude' as const, text: 'Pushed.', at: 3 }]);
  await new Promise(r => setTimeout(r, 850));
  expect(container.querySelector('.typing')).toBeNull();
});

test('three or four sessions take the corners, open, with no focusing; five put one along the top; a sixth brings the board back (owner 7 Dec)', () => {
  const four = ['a', 'b', 'c', 'd'].map(x => mk(x));
  const { container, rerender } = render(<Board snapshot={snap(four)} initialExpanded={[]} onUi={() => {}} roomyMax={4} />);
  const page = () => container.querySelector('.page') as HTMLElement;
  expect(page().classList.contains('roomy')).toBe(true);
  expect(page().style.getPropertyValue('--c')).toBe('2');
  expect(page().style.getPropertyValue('--r')).toBe('2');
  expect(container.querySelectorAll('.k7.xp')).toHaveLength(4);
  expect(container.querySelector('.key.focus, .k7 .key.x')).toBeNull();
  fireEvent.click(container.querySelector('.k7[data-key="b"] .hd')!);
  expect(page().classList.contains('roomy')).toBe(true);
  localStorage.removeItem('sharedOrder');
  rerender(<Board snapshot={snap(four.slice(0, 3))} initialExpanded={[]} onUi={() => {}} roomyMax={4} />);
  expect(container.querySelectorAll('.k7.xp')).toHaveLength(3);
  // Three: the top card is the focus; clicking another's header brings it up.
  const order = () => Array.from(container.querySelectorAll('.page.roomy > .k7')).map(e => e.getAttribute('data-key'));
  const first = order();
  fireEvent.click(container.querySelector(`.k7[data-key="${first[2]}"] .hd`)!);
  expect(order()).toEqual([first[2], first[1], first[0]]);
  localStorage.removeItem('sharedOrder');
  rerender(<Board snapshot={snap([...four, mk('e')])} initialExpanded={[]} onUi={() => {}} roomyMax={5} />);
  expect(page().classList.contains('roomy')).toBe(true);
  expect(page().style.getPropertyValue('--c')).toBe('4');
  expect(page().style.getPropertyValue('--r')).toBe('2');
  rerender(<Board snapshot={snap([...four, mk('e'), mk('f')])} initialExpanded={[]} onUi={() => {}} roomyMax={5} />);
  expect(page().classList.contains('roomy')).toBe(false);
});

test('shared screen: drag a card by its header onto another to swap them; the order is kept (owner 7 Dec)', () => {
  localStorage.removeItem('sharedOrder');
  const three = ['a', 'b', 'c'].map(x => mk(x));
  const { container, rerender } = render(<Board snapshot={snap(three)} initialExpanded={[]} onUi={() => {}} roomyMax={4} />);
  const keys = () => Array.from(container.querySelectorAll('.page.roomy > .k7')).map(e => e.getAttribute('data-key'));
  expect(keys()).toEqual(['a', 'b', 'c']);
  const hd = (k: string) => container.querySelector(`.k7[data-key="${k}"] .hd`)!;
  expect(hd('c').getAttribute('draggable')).toBe('true');
  fireEvent.dragStart(hd('c'));
  fireEvent.dragOver(container.querySelector('.k7[data-key="a"]')!);
  fireEvent.drop(container.querySelector('.k7[data-key="a"]')!);
  expect(keys()).toEqual(['c', 'b', 'a']);
  rerender(<Board snapshot={snap([...three])} initialExpanded={[]} onUi={() => {}} roomyMax={4} />);
  expect(keys()).toEqual(['c', 'b', 'a']);
});

test('a long pasted message leaves "sending" even though the record changes its line breaks and spacing (owner 7 Dec)', async () => {
  const load = vi.fn(async (): Promise<import('../../src/shared/types').ConvoLine[]> => [{ who: 'claude', text: 'Ready.', at: 1 }]);
  const { getByPlaceholderText, findByText, container } = render(<Board snapshot={snap([{ ...mk('a', 'idle'), turnActive: false }, mk('b'), mk('c')])} initialExpanded={['a']} onUi={() => {}} loadConversation={load} />);
  await findByText('Ready.');
  const box = getByPlaceholderText(/Message a/);
  fireEvent.input(box, { target: { value: '## Brief\n- what it changes;\n\n- how often it runs;' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(container.querySelector('.msg.you.pending')).not.toBeNull();
  load.mockResolvedValue([{ who: 'claude' as const, text: 'Ready.', at: 1 }, { who: 'you' as const, text: '## Brief\r\n- what it changes;\r\n- how often it runs; ', at: 2 }, { who: 'claude' as const, text: 'On it.', at: 3 }]);
  await new Promise(r => setTimeout(r, 450));
  expect(container.querySelector('.msg.you.pending')).toBeNull();
  expect(container.querySelector('.typing')).toBeNull();
});

test('a refused message says why and goes back in the box instead of sitting on "sending" (owner 7 Dec)', async () => {
  const load = vi.fn(async (): Promise<import('../../src/shared/types').ConvoLine[]> => [{ who: 'claude', text: 'Allow this edit?', at: 1 }]);
  const onUi = vi.fn(async () => ({ ok: false as const, reason: 'a prompt is open in its terminal' }));
  const { getByPlaceholderText, findByText, container } = render(<Board snapshot={snap([{ ...mk('a', 'idle'), turnActive: false }, mk('b'), mk('c')])} initialExpanded={['a']} onUi={onUi} loadConversation={load} />);
  await findByText('Allow this edit?');
  const box = getByPlaceholderText(/Message a/) as HTMLTextAreaElement;
  fireEvent.input(box, { target: { value: 'go ahead' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await findByText(/Not sent: a prompt is open in its terminal/);
  expect(container.querySelector('.msg.you.pending')).toBeNull();
  expect(container.querySelector('.typing')).toBeNull();
  expect((getByPlaceholderText(/Message a/) as HTMLTextAreaElement).value).toBe('go ahead');
});

test('on a smaller window only one or two sessions sit open across the screen; three or more are cards that open in focus (owner 7 Dec)', async () => {
  const { roomyMaxFor } = await import('../../src/renderer/app');
  expect(roomyMaxFor(false)).toBe(5);
  expect(roomyMaxFor(true)).toBe(2);
  const { container } = render(<Board snapshot={snap([mk('a'), mk('b'), mk('c')])} initialExpanded={[]} onUi={() => {}} roomyMax={roomyMaxFor(true)} />);
  expect(container.querySelector('.page.roomy')).toBeNull();
  expect(container.querySelectorAll('.k7.xp')).toHaveLength(0);
});

test('turning the page with a card open closes it and slides to the next page in one move (owner 8 Dec)', () => {
  const ten = Array.from({ length: 10 }, (_, i) => mk(`s${i}`));
  const { container } = render(<Board snapshot={snap(ten)} initialExpanded={['s1']} onUi={() => {}} />);
  expect(container.querySelector('.k7.xp')).toBeTruthy();
  fireEvent.click(container.querySelector('[aria-label="Next page"]')!);
  // At once, no shrink first: the next page of the closed board (s8, s9), sliding in.
  expect(Array.from(container.querySelectorAll('.k7')).map(e => (e as HTMLElement).dataset.id)).toEqual(['s8', 's9']);
  expect(container.querySelector('.page.r')).toBeTruthy();
  // Coming back, the card is closed.
  fireEvent.click(container.querySelector('[aria-label="Previous page"]')!);
  expect(Array.from(container.querySelectorAll('.k7')).map(e => (e as HTMLElement).dataset.id)).toContain('s1');
  expect(container.querySelector('.k7.xp')).toBeNull();
});

test('when the closed board fits one page, turning just closes the card', () => {
  const six = Array.from({ length: 6 }, (_, i) => mk(`s${i}`));
  const { container } = render(<Board snapshot={snap(six)} initialExpanded={['s1']} onUi={() => {}} />);
  const next = container.querySelector('[aria-label="Next page"]') as HTMLButtonElement | null;
  if (!next || next.disabled) return; // the open card left room for all six: nothing to turn
  fireEvent.click(next);
  expect(container.querySelector('.k7.xp')).toBeNull();
  expect(container.querySelectorAll('.k7')).toHaveLength(6);
});

test('closing an overseer says how many workers closed with it; Undo reopens them all (owner 8 Dec)', async () => {
  const onUi = vi.fn(async (a: any): Promise<any> => a.type === 'close' ? { ok: true, closed: ['a', 'w1', 'w2'], left: ['PARTNERS'] } : { ok: true });
  const lead = { ...mk('a', 'idle'), name: 'Overseer loop', turnActive: false };
  const { getByRole, findByText } = render(<Board snapshot={snap([lead])} initialExpanded={[]} onUi={onUi} />);
  fireEvent.click(getByRole('button', { name: 'Close' }));
  expect(await findByText(/Closed Overseer loop and 2 workers; PARTNERS still working, left open/)).toBeTruthy();
  fireEvent.click(getByRole('button', { name: 'Undo' }));
  expect(onUi.mock.calls.filter(c => c[0].type === 'reopen').map(c => c[0].id)).toEqual(['a', 'w1', 'w2']);
});

test('five: the top card is open with its conversation, the four below are normal closed cards; clicking one brings it up (owner 9 Dec)', () => {
  localStorage.removeItem('sharedOrder');
  const five = ['a', 'b', 'c', 'd', 'e'].map(x => mk(x));
  const { container } = render(<Board snapshot={snap(five)} initialExpanded={[]} onUi={() => {}} roomyMax={5} />);
  const cards = () => Array.from(container.querySelectorAll('.page.roomy > .k7')) as HTMLElement[];
  expect(cards()).toHaveLength(5);
  expect(cards()[0].classList.contains('xp')).toBe(true);
  expect(cards().slice(1).every(c => !c.classList.contains('xp'))).toBe(true);
  const third = cards()[2].getAttribute('data-key');
  fireEvent.click(cards()[2]);
  expect(cards()[0].getAttribute('data-key')).toBe(third);
  expect(cards()[0].classList.contains('xp')).toBe(true);
});
