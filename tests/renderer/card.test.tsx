// @vitest-environment happy-dom
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/preact';
afterEach(cleanup);
import { Card } from '../../src/renderer/components/Card';
import { foldRows, isFinished, progressOf } from '../../src/renderer/components/Parts';
import { Blocks, peerOf } from '../../src/renderer/components/Conversation';
import { placeOpen, colsFor, hasNeighbour, openHeight, openStyle, paginate, pageCols, paginateRows, rowsFor, sectionRows, roomyGrid } from '../../src/renderer/layout';
import { buildReply } from '../../src/renderer/components/Questions';
import type { Session } from '../../src/shared/types';
import { P2 } from './p2';

const mk = (extra: Partial<Session> = {}): Session => ({
  id: 's1', name: 'Re-test trades', kind: 'Build', project: 'backend', cwd: '/p', group: null, lead: false, owned: true, tmuxName: 's1',
  state: 'work', askKind: null, since: 0, status: 'Built 4 of 7 fixes.', phase: 1, questions: [], waitsOn: null,
  branch: 'fix/retest-trades', diff: { added: 214, removed: 61, files: 9 }, pushed: false, ctxPct: 71, helpers: 0,
  turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2, ...extra,
});
const Q = [
  { text: 'Keep the old drafts?', choices: ['Yes', 'No'] },
  { text: 'Retry the import?', choices: ['Yes', 'No', 'Later'] },
  { text: 'Keep Northwind unticked?', choices: ['Keep', 'Tick'] },
];
const draw = (s: Session, onAct = vi.fn()) => render(<Card session={s} onToggle={() => {}} onAct={onAct} now={60_000} />);


const sum = (x: Partial<NonNullable<Session['summary']>> = {}): Session['summary'] => ({ about: 'About it', headline: 'Head', done: [], next: '', needs: '', at: 0, source: 'haiku', ...x });

describe('Card', () => {
  test.each([
    [{ state: 'ask', askKind: 'question' }, 'Waiting on you'], [{ state: 'ask', askKind: 'yourTurn' }, 'Your turn'],
    [{ state: 'stall' }, 'Stalled'], [{ state: 'wait', waitsOn: 'Test fixer A' }, 'Waiting'],
    [{ state: 'work' }, 'Working'], [{ state: 'ready', checks: [{ label: 'Pushed', ok: true, value: 'x' }] }, 'Ready to close'],
  ] as const)('%o shows its badge', (extra, label) => {
    draw(mk(extra as any));
    expect(screen.getByText(label, { selector: '.badge' })).toBeTruthy();
  });
  test('stalled card offers Continue in For you; a waiting card names what it waits on as a chip', () => {
    const { container } = draw(mk({ state: 'stall' }));
    expect(container.querySelector('.yb:not(.none)')!.textContent).toMatch(/went quiet/);
    expect(screen.getByRole('button', { name: /Continue/ })).toBeTruthy();
    draw(mk({ id: 's2', state: 'wait', waitsOn: 'Test fixer A', turnActive: false }));
    expect(screen.getByText('Waits on Test fixer A', { selector: '.chp' })).toBeTruthy();
  });
  test('questions read as a plain numbered list, answered in the reply box (owner 7 Dec: no answer blocks)', () => {
    const onAct = vi.fn();
    const { container } = draw(mk({ state: 'ask', askKind: 'question', questions: Q, turnActive: false }), onAct);
    expect(container.querySelector('.qa .ch button')).toBeNull();
    expect(Array.from(container.querySelectorAll('.yb li, .yb ol > *')).map(e => e.textContent).join('|')).toContain(Q[0].text);
    const box = container.querySelector('.yrow textarea') as HTMLTextAreaElement;
    fireEvent.input(box, { target: { value: 'yes, then keep it' } });
    fireEvent.click(container.querySelector('.yrow button')!);
    expect(onAct).toHaveBeenCalledWith({ type: 'answer', id: 's1', text: 'yes, then keep it' });
  });
});

describe('buildReply', () => {
  test('several questions are numbered and lowercased', () => { expect(buildReply(Q, ['Yes', 'No', 'Keep'])).toBe('1. yes 2. no 3. keep'); });
  test('one question sends the pick as is', () => { expect(buildReply([{ text: 'Which?', choices: ['Leave it', 'Delete now'] }], ['Leave it'])).toBe('Leave it'); });
  test('skipped questions are left out', () => { expect(buildReply(Q, ['Yes', null, 'Tick'])).toBe('1. yes 3. tick'); });
});

describe('Card behaviour kept from Plan 2', () => {
  test('says it is still working instead of silently disabling Send (Review Focus 5)', () => {
    render(<Card session={mk({ state: 'stall', turnActive: true })} onToggle={() => {}} onAct={vi.fn()} now={0} />);
    expect(screen.getByText(/still working/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Continue/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  test('a permission prompt says answer it in the Terminal tab, with no reply box (owner 7 Dec wording)', () => {
    draw(mk({ state: 'ask', askKind: 'prompt', turnActive: false, status: 'Claude needs permission to use Bash' }));
    expect(screen.getByText(/Answer it in the Terminal tab/)).toBeTruthy();
    expect(screen.queryByPlaceholderText(/reply to/)).toBeNull();
  });
  test('idle and waiting cards can be closed; working cards cannot', () => {
    const onAct = vi.fn();
    draw(mk({ id: 'i', state: 'idle', turnActive: false }), onAct);
    fireEvent.click(screen.getByRole('button', { name: /Close/ }));
    expect(onAct).toHaveBeenCalledWith({ type: 'close', id: 'i', force: false });
    cleanup();
    draw(mk({ state: 'work', turnActive: true }));
    expect(screen.queryByRole('button', { name: /Close/ })).toBeNull();
  });
  test('no Idle badge (owner 9 Dec): never prompted is Not started; a turn just ended reads Working until its summary decides', () => {
    draw(mk({ state: 'idle', turnActive: false, since: 0, lastText: '' }));
    expect(screen.getByText('Not started')).toBeTruthy();
    cleanup();
    draw(mk({ state: 'idle', turnActive: false, since: Date.now() - 1000, lastText: 'Built it.', summary: null }));
    expect(screen.getByText('Working', { selector: '.badge' })).toBeTruthy();
  });
  test('message formatting marks are stripped for display', () => {
    draw(mk({ state: 'idle', turnActive: false, lastText: '## OTHERS (areas)\n- **On dev:** `photos` live' }));
    expect(screen.getByText('OTHERS (areas)', { selector: '.now' })).toBeTruthy();
  });
  test('background work reads plainly; a named session reads "Waits on"', () => {
    draw(mk({ id: 'a', state: 'wait', turnActive: false, waitsOn: 'background: Wait 20 min for cloud suite' }));
    expect(screen.getByText('background: Wait 20 min for cloud suite')).toBeTruthy();
    draw(mk({ id: 'b', state: 'wait', turnActive: false, waitsOn: 'LEAD' }));
    expect(screen.getByText('Waits on LEAD')).toBeTruthy();
  });
  test('clicking anywhere on the tile opens it; buttons keep their own click', () => {
    const onToggle = vi.fn(), onAct = vi.fn();
    const { container } = render(<Card session={mk({ state: 'idle', turnActive: false, summary: sum({ next: 'Run the suite' }) })} onToggle={onToggle} onAct={onAct} now={60_000} />);
    fireEvent.click(screen.getByText('Run the suite'));
    fireEvent.click(container.querySelector('.mt')!);
    expect(onToggle).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onAct).toHaveBeenCalledWith({ type: 'close', id: 's1', force: false });
  });
});

describe('Panels card (owner 7 Dec)', () => {
  const slots = (c: Element) => Array.from(c.querySelector('.k7 .xin')!.children).map(e => e.className.split(' ').slice(0, 2).join(' '));
  test('every card has the same slots in the same order, empty or busy', () => {
    const order = ['hd', 'about', 'now', 'chips', 'pn yb', 'pn pg', 'two', 'dl', 'mt'];
    const a = draw(mk({ state: 'idle', turnActive: false }));
    expect(slots(a.container)).toEqual(order);
    cleanup();
    const b = draw(mk({ state: 'ask', askKind: 'yourTurn', turnActive: false, summary: sum({ forYou: ['Say go'], findings: ['Billing hides when slow'], steps: [{ t: 'Asked', done: true }, { t: 'Your check', done: false }] }) }));
    expect(slots(b.container)).toEqual(order);
  });
  test('For you is the orange box with the numbered list; empty says Nothing for you', () => {
    const { container } = draw(mk({ state: 'work', summary: sum({ forYou: ['Set SocialCo off before 13:56', 'Hard refresh'] }) }));
    const yb = container.querySelector('.yb')!;
    expect(yb.classList.contains('none')).toBe(false);
    expect(Array.from(yb.querySelectorAll('li')).map(l => l.textContent)).toEqual(['Set SocialCo off before 13:56', 'Hard refresh']);
    cleanup();
    expect(draw(mk({ state: 'work' })).container.querySelector('.yb.none')!.textContent).toBe('Nothing for you');
  });
  test('Found replaces Done when the summary has findings', () => {
    draw(mk({ summary: sum({ done: ['Compared rows'], findings: ['Skins sits below the fold'] }) }));
    expect(screen.getByText('Found')).toBeTruthy();
    expect(screen.queryByText('Compared rows')).toBeNull();
  });
  test('progress: own task list, else plan, else worked-out steps (dashed, "estimated"), else says none', () => {
    const t = draw(mk({ tasks: [{ id: '1', text: 'Write tests', status: 'completed' }, { id: '2', text: 'Build it', status: 'in_progress' }, { id: '3', text: 'Push', status: 'pending' }] as any }));
    expect(t.container.querySelector('.pg .big')!.textContent).toBe('1 / 3Build it');
    expect(Array.from(t.container.querySelectorAll('.pg .segs s')).map(x => x.className)).toEqual(['d', 'c', 'o']);
    cleanup();
    const p = draw(mk({ progress: { done: 16, total: 18, label: '17 · Part 2 proof and close', source: 'plan', since: 0 } }));
    expect(p.container.querySelector('.pg .ph')!.textContent).toMatch(/^Plan/);
    expect(p.container.querySelector('.pg .big span')!.textContent).toBe('17 · Part 2 proof and close');
    cleanup();
    const st = draw(mk({ state: 'ask', askKind: 'yourTurn', turnActive: false, summary: sum({ steps: [{ t: 'Asked', done: true }, { t: 'Your check', done: false }] }) }));
    expect(st.container.querySelector('.pg .segs.est')).toBeTruthy();
    expect(st.container.querySelector('.pg .ph em')!.textContent).toBe('estimated');
    expect(Array.from(st.container.querySelectorAll('.pg .segs s')).map(x => x.className)).toEqual(['d', 'y']);
    cleanup();
    expect(draw(mk({})).container.querySelector('.pg .empty')!.textContent).toBe('No plan or steps yet');
  });
  test('an overseer shows one row per teammate with a bar', () => {
    const lead = mk({ id: 'L', role: 'lead', group: 'Team · OVERSEER' } as any);
    const door = mk({ id: 'D', peerName: 'DOOR2', role: 'worker', group: 'Team · OVERSEER', progress: { done: 16, total: 18, label: '17 · close', source: 'plan', since: 0 } } as any);
    const { container } = render(<Card session={lead} team={[door]} onToggle={() => {}} onAct={() => {}} now={0} />);
    const row = container.querySelector('.tm')!;
    expect(row.querySelector('b')!.textContent).toBe('Re-test trades'); // its card name, not Claude Code's DOOR2 (owner 9 Dec)
    expect((row.querySelector('.bar i') as HTMLElement).style.width).toBe('89%');
    expect(row.querySelector('em')!.textContent).toBe('16/18');
  });
  test('lock chips: holder, place in the queue, pushing', () => {
    const lock = { holder: { sessionId: 'x', label: 'replay', since: 0 }, waiting: [{ sessionId: 's1', label: 'pest', since: 0 }], pushes: [{ sessionId: 's1', label: 'origin HEAD', since: 0 }] };
    render(<Card session={mk()} lock={lock} onToggle={() => {}} onAct={() => {}} now={15 * 60_000} />);
    expect(screen.getByText('2nd for the test lock · 15m')).toBeTruthy();
    expect(screen.getByText('Pushing · 15m')).toBeTruthy();
  });
  test('finished: what it did, left for you, noted for later with where, Safe to close and Close session', () => {
    const s = mk({ state: 'idle', turnActive: false, pushed: true, summary: sum({ finished: { did: ['Billboard fix live on dev'], left: ['Confirm two calls'], later: [{ t: 'Prod promote note', where: 'MORNING-partners.md' }] } }) });
    expect(isFinished(s)).toBe(true);
    const { container } = render(<Card session={s} onToggle={() => {}} onAct={() => {}} now={0} open />);
    expect(screen.getByText('Finished', { selector: '.badge' })).toBeTruthy();
    expect(screen.getByText('Safe to close')).toBeTruthy();
    expect(container.querySelector('.yb .ph')!.textContent).toMatch(/Left for you/);
    expect(screen.getByText('MORNING-partners.md')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close session' })).toBeTruthy();
  });
  test('open: the whole plan, folded (early done tasks to one line, far ones to "and N more"), beside the conversation', () => {
    const items = Array.from({ length: 18 }, (_, i) => ({ n: String(i + 1), t: `Task ${i + 1}`, done: i < 16 }));
    const { container } = render(<Card session={mk({ owned: false, tmuxName: null, progress: { done: 16, total: 18, label: '17 · close', source: 'plan', since: 0, items } })} onToggle={() => {}} onAct={() => {}} now={0} open loadConversation={async () => []} />);
    const rows = Array.from(container.querySelectorAll('.xcol .rows .r')).map(r => r.className.replace('r ', '') + ':' + r.querySelector('b')!.textContent);
    expect(rows).toEqual(['fold:1–13', 'd:14', 'd:15', 'd:16', 'c:17', 'o:18']);
    expect(container.querySelector('.xright .cv')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open in Ghostty/ })).toBeTruthy();
  });
});

test('foldRows keeps the current row and three done before it', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ k: (i < 10 ? 'd' : i === 10 ? 'c' : 'o') as any, n: String(i + 1), t: '' }));
  const f = foldRows(rows);
  expect(f.map(r => r.k)).toEqual(['fold', 'd', 'd', 'd', 'c', 'o', 'o', 'o', 'o', 'o', 'more']);
  expect(f[0].n).toBe('1–7'); expect(f.at(-1)!.t).toBe('and 14 more');
});

describe('opening in place (owner 7 Dec)', () => {
  test('the open card takes four card spots (two by two), shifted left from the last column', () => {
    expect(placeOpen(0, 3)).toEqual({ col: 0, row: 0, span: 2, rows: 2 }); // four card spots
    expect(placeOpen(2, 3)).toEqual({ col: 1, row: 0, span: 2, rows: 2 }); // last column: grows left
    expect(placeOpen(4, 4)).toEqual({ col: 0, row: 1, span: 2, rows: 2 });
    expect(placeOpen(3, 2)).toEqual({ col: 0, row: 1, span: 2, rows: 1 }); // fills the width: one row, sized to its contents
    expect(placeOpen(3, 1)).toEqual({ col: 0, row: 3, span: 1, rows: 1 });
  });
  test('beside other cards it takes their row height; alone it takes its contents, capped by the window', () => {
    expect(hasNeighbour(0, 4, 3, 2)).toBe(true);
    expect(hasNeighbour(0, 1, 3, 2)).toBe(false); // only card
    expect(hasNeighbour(0, 4, 2, 2)).toBe(false); // two columns: it fills the row
    expect(hasNeighbour(1, 4, 3, 2)).toBe(false); // last row, nothing left to sit beside it
    // Board rows are card rows of one height; the open card spans two of them and has no height of its own.
    expect(openStyle({ col: 1, row: 1, span: 2, rows: 2 }, { alone: false, height: 0 })).toEqual({ gridColumn: '2 / span 2', gridRow: '2 / span 2' });
    expect(openStyle({ col: 0, row: 0, span: 2 }, { alone: true, height: 900 })).toEqual({ gridColumn: '1 / span 2', gridRow: '1 / span 1' });
    expect(openHeight(2000, 1200)).toBe(1160); expect(openHeight(300, 1200)).toBe(540); expect(openHeight(0, 1200)).toBe(540);
  });
  test('columns match the grid', () => { expect(colsFor(1700)).toBe(3); expect(colsFor(1000)).toBe(1); expect(colsFor(1100)).toBe(2); });
});

describe('conversation formatting', () => {
  test('lists, tables, bold, code and the Insight box', () => {
    const { container } = render(<Blocks text={'Found it.\n\n1. **Skins** is below the fold\n2. Billing waits on `useBillingConfig`\n\n| Group | Rows |\n|---|---|\n| Work | 3 |\n\n`★ Insight ─────────────────────`\n- A slow request hides it\n`─────────────────────────────`'} />);
    expect(container.querySelectorAll('ol li')).toHaveLength(2);
    expect(container.querySelector('ol b')!.textContent).toBe('Skins');
    expect(container.querySelector('ol code')!.textContent).toBe('useBillingConfig');
    expect(container.querySelector('table td')!.textContent).toBe('Work');
    expect(container.querySelector('.insight li')!.textContent).toBe('A slow request hides it');
  });
  test('a message from another session shows as that session', () => {
    expect(peerOf('Another Claude session sent a message:\n<cross-session-message from="uds:/x" from-name="PARTNERS">\nPARTNERS → DOOR2: heads-up, docs push\n</cross-session-message>')).toEqual({ from: 'PARTNERS', body: 'heads-up, docs push' });
  });
});

describe('pages of eight (owner 7 Dec: the board always fits one page; swipe for the next eight)', () => {
  test('sessions split into pages of eight spots, in board order', () => {
    const ids = Array.from({ length: 19 }, (_, i) => `s${i}`);
    expect(paginate(ids, () => 1).map(p => p.length)).toEqual([8, 8, 3]);
    expect(paginate([], () => 1)).toEqual([[]]);
  });
  test('a card open alone in its section uses the full width instead of leaving half the page empty', () => {
    expect(placeOpen(0, 4, 1)).toMatchObject({ col: 0, span: 4, rows: 1 });
    expect(placeOpen(0, 4, 5)).toMatchObject({ span: 2, rows: 2 });
  });
});

test('a wide window gets four columns, so eight sessions fit in two rows', () => {
  expect(pageCols(2100)).toBe(4);
  expect(pageCols(3000)).toBe(4);
  expect(pageCols(900)).toBe(2);
});

test('a smaller window holds fewer sessions a page: columns times the rows that fit', () => {
  const ids = Array.from({ length: 9 }, (_, i) => `s${i}`);
  expect(paginate(ids, () => 1, 2 * 1).map(p => p.length)).toEqual([2, 2, 2, 2, 1]);
  expect(paginate(ids, () => 1, 4 * 2).map(p => p.length)).toEqual([8, 1]);
});

describe('pages by rows (owner 7 Dec: no session lost, nothing left on the wrong page)', () => {
  const items = (team: number, other: number) => [
    ...Array.from({ length: team }, (_, i) => ({ key: `t${i}`, section: 'team' })),
    ...Array.from({ length: other }, (_, i) => ({ key: `o${i}`, section: 'other' })),
  ];
  const cols = () => 4;
  test('a team of 4 and 3 others fill two rows: one page', () => {
    expect(paginateRows(items(4, 3), { cols, rows: 2 })).toEqual([['t0', 't1', 't2', 't3', 'o0', 'o1', 'o2']]);
  });
  test('each section starts its own row; a fifth other goes to the next page', () => {
    expect(paginateRows(items(4, 5), { cols, rows: 2 }).map(p => p.length)).toEqual([8, 1]);
  });
  test('an open card fills two rows of its section, so the others move to the next page together', () => {
    expect(paginateRows(items(4, 3), { cols, rows: 2, open: 't2' })).toEqual([['t0', 't1', 't2', 't3'], ['o0', 'o1', 'o2']]);
  });
  test('closing it brings them back: the split never depends on which page is showing', () => {
    expect(paginateRows(items(4, 3), { cols, rows: 2, open: undefined })).toHaveLength(1);
  });
  test('one row a page (small window): an open card gets a page to itself', () => {
    expect(paginateRows(items(3, 0), { cols: () => 2, rows: 1, open: 't1' })).toEqual([['t0'], ['t1'], ['t2']]);
  });
  test('every session is on exactly one page', () => {
    const all = paginateRows(items(6, 7), { cols: () => 3, rows: 2, open: 'o3' }).flat();
    expect(all.sort()).toEqual(items(6, 7).map(i => i.key).sort());
  });
});

test('rows a page come from the window height only, so a card growing a line never drops a whole row (owner 7 Dec)', () => {
  expect(rowsFor(1400)).toBe(2);
  expect(rowsFor(1240)).toBe(2);
  expect(rowsFor(900)).toBe(1);
  expect(rowsFor(1000)).toBe(2);
  expect(rowsFor(0)).toBe(2);
});

test('each section on a page gets the card rows it uses, so every card row is the same height (owner 7 Dec)', () => {
  const page = [{ key: 't0', section: 'team' }, { key: 't1', section: 'team' }, { key: 't2', section: 'team' }, { key: 'o0', section: 'other' }];
  expect([...sectionRows(page, { cols: () => 4, rows: 2 }).entries()]).toEqual([['team', 1], ['other', 1]]);
  expect(sectionRows(page, { cols: () => 4, rows: 2, open: 't1' }).get('team')).toBe(2);
});

test('testing mode: a session running tests in the background says Testing, edges yellow, and shows how far through (owner 7 Dec)', () => {
  const { container } = draw(mk({ state: 'wait', turnActive: false, pending: [{ id: 'b', kind: 'job', label: 'Unit tests', since: 0, test: 'live', progress: { done: 63, total: 2400, failed: 2 } }] }));
  expect(container.querySelector('.badge')!.textContent).toBe('Testing');
  expect(container.querySelector('.k7')!.classList.contains('testing')).toBe(true);
  expect(container.querySelector('.testbar')!.textContent).toContain('63/2400');
  expect(container.querySelector('.testbar')!.textContent).toContain('2 failed');
  expect(container.querySelector('.testbar')!.classList.contains('bad')).toBe(true);
  cleanup();
  const ci = draw(mk({ state: 'wait', turnActive: false, pending: [{ id: 'c', kind: 'job', label: 'Watch the dev deploy', since: 0, test: 'ci' }] }));
  expect(ci.container.querySelector('.badge')!.textContent).toBe('CI running');
  expect(ci.container.querySelector('.testbar .tb.run')).not.toBeNull();
});

test('the For you reply keeps a pasted multi-line message whole (owner 7 Dec: a one-line field dropped the line breaks)', () => {
  const onAct = vi.fn();
  const { container } = render(<Card session={mk({ state: 'ask', askKind: 'yourTurn', turnActive: false, owned: true, tmuxName: 'plain', summary: { headline: 'h', forYou: ['Pick one'] } as any })} now={Date.now()} onToggle={() => {}} onAct={onAct} />);
  const box = container.querySelector('.yrow textarea') as HTMLTextAreaElement;
  expect(box).toBeTruthy();
  const text = 'first line\nsecond line\n\nthird line';
  fireEvent.input(box, { target: { value: text } });
  fireEvent.click(container.querySelector('.yrow button')!);
  expect(onAct).toHaveBeenCalledWith({ type: 'answer', id: expect.any(String), text });
});

test('Next falls back to the next task, then what it is doing, never a bare dash with a tool line (owner 7 Dec)', () => {
  const base = { state: 'work' as const, turnActive: true, activity: 'running git commit', summary: { headline: 'h', next: '' } as any };
  const a = render(<Card session={mk({ ...base, tasks: [{ text: 'Done bit', status: 'completed' }, { text: 'Read the build stages', status: 'pending' }] })} now={60_000} onToggle={() => {}} onAct={() => {}} />);
  expect(a.container.querySelector('.pr .nx')?.textContent).toBe('Read the build stages');
  expect(a.container.querySelector('.pr .act')).toBeNull();
  cleanup();
  const b = render(<Card session={mk({ ...base, tasks: [] })} now={60_000} onToggle={() => {}} onAct={() => {}} />);
  expect(b.container.querySelector('.pr .nx')?.textContent).toBe('Now: Running git commit');
});

test('no Explain simply button (owner 9 Dec: never used); a quiet session still gets "Ask what\'s wrong", and his words go to his column, not the card', async () => {
  const explain = vi.fn(async () => ({ say: 'It stopped waiting on a test lock.' }));
  (globalThis as any).dash = { darrow: { explain, get: async () => ({ model: 'claude', muted: false, hasDeepseek: false }), onSay: () => () => {} } };
  const { queryByText, container } = render(<Card session={mk({ state: 'work' })} onToggle={() => {}} onAct={() => {}} now={0} open />);
  expect(queryByText('Explain simply')).toBeNull();
  cleanup();
  const r = render(<Card session={mk({ state: 'stall' })} onToggle={() => {}} onAct={() => {}} now={0} open />);
  fireEvent.click(r.getByText("Ask what's wrong"));
  await r.findByText("Ask what's wrong");
  expect(explain).toHaveBeenLastCalledWith('s1', 'wrong');
  expect(r.container.querySelector('.explain')).toBeNull();
  delete (globalThis as any).dash;
});

test('an outside session offers Move into the app, and says to exit it in Ghostty first while it still runs there (spec 9)', async () => {
  const onAct = vi.fn(async () => ({ ok: false, reason: 'Exit it in Ghostty first: it moves in once it ends' }));
  const { getByText, findByText } = render(<Card session={mk({ owned: false, tmuxName: null })} onToggle={() => {}} onAct={onAct} now={0} open />);
  fireEvent.click(getByText('Move into the app'));
  expect(onAct).toHaveBeenCalledWith({ type: 'moveIn', id: 's1' });
  await findByText('Exit it in Ghostty first…');
});

test('the terminal title the program sets is shared with anything showing it (spec 9 parity)', async () => {
  const { setTermTitle, useTermTitle } = await import('../../src/renderer/components/Terminal');
  const Show = () => <span class="t">{useTermTitle('plain')}</span>;
  const { container } = render(<Show />);
  setTermTitle('plain', '✳ Channeling…');
  await new Promise(r => setTimeout(r, 0));
  expect(container.querySelector('.t')?.textContent).toBe('✳ Channeling…');
});

test('a line that starts with spaces then # never stalls the message parser (7 Dec: a diff in a message ran the window out of memory)', async () => {
  const { Blocks } = await import('../../src/renderer/components/Conversation');
  const text = '```diff\n     exit 0\n fi\n \n+# While the dashboard is open\n # Detached subshell — hook returns\n```\nAfter.';
  const { container } = render(<Blocks text={text} />);
  expect(container.textContent).toContain('Detached subshell');
  expect(container.textContent).toContain('After.');
  expect(container.querySelectorAll('p').length).toBeLessThan(10);
});

const CHOICE = { at: 0, questions: [{ question: 'Which store rule?', header: 'Rule', multi: false, options: [{ label: 'Website first', description: '' }, { label: 'Square first', description: '' }] }] };

test('a question box: "Question for you"; the open card answers it where the message box is, a closed card offers Answer (owner 7 Dec)', () => {
  const s = mk({ state: 'ask', askKind: 'prompt', turnActive: false, status: 'Which store rule?', choice: CHOICE });
  const open = render(<Card session={s} onToggle={() => {}} onAct={() => {}} now={0} open loadConversation={async () => []} />);
  expect(open.getAllByText('Question for you').length).toBeGreaterThan(0);
  expect(open.container.querySelector('.cv .cvq')?.textContent).toContain('Website first');
  expect(open.getByRole('button', { name: 'Send answers' })).toBeTruthy();
  expect(open.queryByPlaceholderText(/Message /)).toBeNull(); // the box takes the message box's place, as in Claude Code
  expect(open.getByText('Answer below.')).toBeTruthy();
  cleanup();
  const onToggle = vi.fn();
  const closed = render(<Card session={s} onToggle={onToggle} onAct={() => {}} now={0} />);
  expect(closed.queryByRole('button', { name: 'Send answers' })).toBeNull();
  fireEvent.click(closed.getByRole('button', { name: 'Answer' }));
  expect(onToggle).toHaveBeenCalled();
});

test('a permission prompt: "Needs permission", and an orange bar says to answer in the Terminal tab (owner 7 Dec)', async () => {
  const { badgeText } = await import('../../src/renderer/components/Card');
  const s = mk({ state: 'ask', askKind: 'prompt', turnActive: false, status: 'Claude needs your permission to use Bash' });
  expect(badgeText(s)).toBe('Needs permission');
  const { Conversation } = await import('../../src/renderer/components/Conversation');
  const r = render(<Conversation id="s1" name="x" load={async () => []} prompt terminal={<div>TERM</div>} />);
  expect(r.getByText(/answer it below/)).toBeTruthy(); // it opens on the Terminal tab
  fireEvent.click(r.getByRole('button', { name: 'Messages' }));
  expect(r.getByText(/answer it in the Terminal tab/)).toBeTruthy();
  fireEvent.click(r.getByRole('button', { name: /Go to Terminal/ }));
  expect(r.getByText(/answer it below/)).toBeTruthy();
});

test('a running test says what it is doing now and what is left, in plain words (owner 9 Dec)', () => {
  const status = { now: 'Round 1 of 2 done, settling 5 min', left: 'Round 2: three venues again, then the menu check', at: 0 };
  const { container } = draw(mk({ state: 'wait', turnActive: false, pending: [{ id: 'b', kind: 'job', label: 'Run the dish ranking live test', since: 0, test: 'live', progress: { last: '=== settle 300 s 03:26:53' }, status }] }));
  const bar = container.querySelector('.testbar')!;
  expect(bar.querySelector('.tc')!.textContent).toContain('Round 1 of 2 done, settling 5 min');
  expect(bar.textContent).not.toContain('settle 300 s 03:26:53'); // the plain line replaces the raw log line
  expect(bar.querySelector('.tleft')!.textContent).toBe('Left: Round 2: three venues again, then the menu check');
  cleanup();
  const none = draw(mk({ state: 'wait', turnActive: false, pending: [{ id: 'b', kind: 'job', label: 'x', since: 0, test: 'live', status: { ...status, left: '' } }] }));
  expect(none.container.querySelector('.tleft')).toBeNull();
});

test('no plan of its own and a test running: the Progress panel is the test run, counted and staged (owner 9 Dec)', () => {
  const status = { now: 'Round 1 done, settling', left: 'Round 2', at: 0, count: { done: 3, total: 6, unit: 'signups' },
    stages: [{ t: 'Round 1', done: true }, { t: 'Settle', done: true }, { t: 'Menu check', done: false }, { t: 'Round 2', done: false }] };
  const s = mk({ state: 'wait', turnActive: false, progress: null, pending: [{ id: 'b', kind: 'job', label: 'Run the dish ranking live test', since: 0, test: 'live', status }] });
  const p = progressOf({ s, now: 0, team: [], names: {} });
  expect(p).toMatchObject({ kind: 'count', title: 'Test run', n: 3, of: 6, cur: 'Round 1 done, settling', meta: '3 of 6 signups' });
  if (p.kind === 'count') {
    expect(p.segs).toEqual(['d', 'd', 'c', 'o']);
    expect(p.rows.map(r => [r.k, r.t, r.note ?? ''])).toEqual([['d', 'Round 1', ''], ['d', 'Settle', ''], ['c', 'Menu check', 'now'], ['o', 'Round 2', '']]);
  }
  const planned = mk({ state: 'wait', turnActive: false, progress: { done: 2, total: 5, label: 'p', source: 'plan', since: 0 }, pending: s.pending });
  expect(progressOf({ s: planned, now: 0, team: [], names: {} })).toMatchObject({ title: 'Plan' });
});

test('the test bar fills from the count when the log has no counter of its own (owner 9 Dec)', () => {
  const status = { now: 'Round 1 done', left: '', at: 0, count: { done: 3, total: 6, unit: 'signups' } };
  const { container } = draw(mk({ state: 'wait', turnActive: false, pending: [{ id: 'b', kind: 'job', label: 'x', since: 0, test: 'live', progress: { last: 'settle' }, status }] }));
  expect(container.querySelector('.testbar .tc')!.textContent).toContain('3/6 signups · Round 1 done');
  expect((container.querySelector('.testbar .tb i') as HTMLElement).style.width).toBe('50%');
});

test('a session with a test still running is never Finished, even when its summary says the work is done (9 Dec)', () => {
  const s = mk({ state: 'wait', turnActive: false, summary: { about: '', headline: '', done: [], next: '', needs: '', at: 0, source: 'haiku', finished: { did: ['x'], left: [], later: [] } },
    pending: [{ id: 'b', kind: 'job', label: 'Run the live test', since: 0, test: 'live' }] });
  expect(isFinished(s)).toBe(false);
  expect(isFinished({ ...s, pending: [] })).toBe(true);
});

test('a turn that ends by asking the owner is Your turn at once, before its new summary arrives (owner 9 Dec)', async () => {
  const { yourTurn } = await import('../../src/renderer/status');
  const old = { about: '', headline: 'Rebuilding', done: [], next: 'restart the app', needs: '', at: 1_000, source: 'haiku' as const, forYou: [] };
  const base = { state: 'idle' as const, turnActive: false, since: Date.now() - 1000, summary: old };
  expect(yourTurn(mk({ ...base, lastText: 'Here is how drops would work.\n\nSay go when you want it.' }))).toBe(true);
  expect(yourTurn(mk({ ...base, lastText: 'Both fixes are live.\n\nShall I also do the drops?' }))).toBe(true);
  expect(yourTurn(mk({ ...base, lastText: 'Both fixes are live. If you’d rather keep the old colours, say so.' }))).toBe(false);
  // Once the new summary is in and it is not Finished or waiting, it is the owner's turn either way (9 Dec: no Idle).
  expect(yourTurn(mk({ ...base, summary: { ...old, at: Date.now() }, lastText: 'Say go when you want it.' }))).toBe(true);
  expect(isFinished(mk({ ...base, summary: { ...old, finished: { did: ['x'], left: [], later: [] } }, lastText: 'Say go when you want it.' }))).toBe(false);
});

test('a plan step left open near the start is not marked now; the step after the furthest done one is (owner 9 Dec)', () => {
  const items = [{ n: '0', t: 'Coordination', done: false }, { n: '1', t: 'a', done: true }, { n: '2', t: 'b', done: true }, { n: '3', t: 'c', done: false }];
  const s = mk({ state: 'work', turnActive: true, progress: { done: 2, total: 4, label: '3 · c', source: 'plan', since: 0, items } });
  const p = progressOf({ s, now: 0, team: [], names: {} });
  if (p.kind !== 'count') throw new Error('count');
  expect(p.rows.map(r => [r.n, r.k, r.note ?? ''])).toEqual([['0', 'o', ''], ['1', 'd', ''], ['2', 'd', ''], ['3', 'c', 'now']]);
  expect(foldRows(p.rows, 1, 5).some(r => r.n === '3' && r.k === 'c')).toBe(true);
});

test("the footer shows the session's share of your week an hour; nothing when it spent nothing (owner 10 Dec)", () => {
  const a = render(<Card session={mk({ state: 'work', weekPerHour: 2.43 })} onToggle={() => {}} onAct={() => {}} now={0} />);
  expect(a.container.textContent).toContain('2.4% of week/h');
  cleanup();
  const b = render(<Card session={mk({ state: 'work', weekPerHour: null })} onToggle={() => {}} onAct={() => {}} now={0} />);
  expect(b.container.textContent).not.toContain('of week/h');
});

test("a Stopped card offers Ask what's wrong too", () => {
  const r = render(<Card session={mk({ state: 'idle', turnActive: false, interrupted: true, lastText: 'Moving on:', progress: { done: 1, total: 3, label: 'x', at: 0 } as any })} onToggle={() => {}} onAct={() => {}} now={0} open />);
  expect(r.getByText("Ask what's wrong")).toBeTruthy();
});

test('owner 10 Dec: two sessions stack one above the other on a big board, side by side on a smaller one', () => {
  expect(roomyGrid(2, 2200, 1400)).toEqual({ cols: 1, rows: 2 });
  expect(roomyGrid(2, 1800, 1000)).toEqual({ cols: 1, rows: 2 });
  expect(roomyGrid(2, 1400, 900)).toEqual({ cols: 2, rows: 1 });
  expect(roomyGrid(2, 2200, 900)).toEqual({ cols: 2, rows: 1 });
  expect(roomyGrid(2, 0, 0)).toEqual({ cols: 2, rows: 1 });
  expect(roomyGrid(1, 2200, 1400)).toEqual({ cols: 1, rows: 1 });
  expect(roomyGrid(3, 2200, 1400)).toEqual({ cols: 2, rows: 2 });
  expect(roomyGrid(4, 2200, 1400)).toEqual({ cols: 2, rows: 2 });
  expect(roomyGrid(5, 2200, 1400)).toEqual({ cols: 4, rows: 2 });
});
