import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { Action, ActionResult, BoardSnapshot, DashApi, Session, Todo } from '../shared/types';
import { TodoDrawer } from './components/TodoDrawer';
import { DecisionsDrawer } from './components/DecisionsDrawer';
import { todoView } from '../shared/todos';
import { Confirm } from './components/Confirm';
import { NewSession } from './components/NewSession';
import { Jump } from './components/Jump';
import { focusOf, routeKey } from './keys';
import { dash, sections as splitSections, useBoard } from './store';
import { closeTerminal } from './components/Terminal';
import { Card } from './components/Card';
import type { LoadConversation } from './components/Conversation';
import { pageCols as colsFor, hasNeighbour, openHeight, openStyle, paginateRows, placeOpen, play, roomyGrid, rowsFor, sectionRows, snap, snapGhosts, type Ghost } from './layout';
const OTHER = '\u0000other';
import { useRef } from 'preact/hooks';
import { DarrowColumn } from './components/DarrowColumn';
import { AwayScreen } from './components/AwayScreen';
import { AllTerminals } from './components/AllTerminals';
import { TopBar } from './components/TopBar';
import { isFinished } from './status';
import { displayName, openDecisions, openSupport } from '../shared/names';
import { Section } from './components/Section';
import { TeamFrame } from './components/TeamFrame';
import { InstallScreen } from './components/InstallScreen';

/** How many sessions sit open across the screen: five on a full-size window; on a smaller one only one or two, and
 *  three or more are cards that open in focus (owner 7 Dec: the shared screen was unreadable there). */
export const roomyMaxFor = (small: boolean) => (small ? 2 : 5);

export function App() {
  const { snapshot } = useBoard();
  const [small, setSmall] = useState(false);
  useEffect(() => dash()?.onFit?.(l => setSmall(!!l?.small)), []);
  const [ui, setUi] = useState<Awaited<ReturnType<DashApi['ui']>> | null>(null);
  const [installing, setInstalling] = useState(true);
  const [creating, setCreating] = useState(false);
  /** A to-do going to a new session (owner 10 Dec): fills in New session, then the item is marked as sent. */
  const [prefill, setPrefill] = useState<{ text: string; id?: string } | null>(null);
  useEffect(() => dash()?.todo?.onSend(t => { refreshUi(); setPrefill(t); setCreating(true); }), []);
  const [error, setError] = useState<string | null>(null);
  const refreshUi = () => dash()?.ui().then(setUi) ?? setUi({ expanded: [], heights: {}, setups: [], recentDirs: [] });
  useEffect(() => { refreshUi(); }, []);
  // To do and Notes stay usable beside New session (owner 10 Dec): the drawer sits above the dialog's backdrop.
  useEffect(() => { document.body.classList.toggle('newopen', creating); }, [creating]);
  if (!ui) return null;
  const api = dash();
  const run = async (a: Action) => {
    const r = await api?.act(a);
    if (r && !r.ok) setError(r.reason);
    else {
      if (a.type === 'new' && prefill?.id) void api?.todo?.op({ op: 'sent', id: prefill.id, name: a.req.name || a.req.prompt.split('\n')[0].slice(0, 40) });
      setCreating(false); setPrefill(null);
    }
    refreshUi();
  };
  return (
    <>
      <Board roomyMax={roomyMaxFor(small)} snapshot={snapshot} initialExpanded={ui.expanded} heights={ui.heights} onUi={a => api?.act(a)} loadConversation={api?.conversation} onNew={() => { refreshUi(); setPrefill(null); setCreating(true); }}
        onSendTodo={t => { refreshUi(); setPrefill({ text: t.text, id: t.id }); setCreating(true); }} />
      {creating && api && (
        <NewSession key={prefill?.id ?? prefill?.text ?? 'blank'} initialPrompt={prefill?.text} recentDirs={ui.recentDirs} setups={ui.setups} teams={[...new Set(snapshot.sessions.filter(s => s.group && !s.closedAt).map(s => s.group!))]} countTasks={api.countTasks} pickFile={api.pickFile} pickFolder={api.pickFolder}
          onStart={req => void run({ type: 'new', req })} onStartSetup={name => void run({ type: 'startSetup', name })}
          onSaveSetup={name => void run({ type: 'saveSetup', name })} onClose={() => { setCreating(false); setPrefill(null); }}
          onNotes={() => window.dispatchEvent(new Event('dash:todo-open'))} />
      )}
      {error && <Confirm title="That didn’t work" okLabel="OK" onOk={() => setError(null)} onCancel={() => setError(null)}><p class="dim2">{error}</p></Confirm>}
      {installing && <InstallScreen onDone={() => setInstalling(false)} />}
    </>
  );
}

export interface BoardProps { snapshot: BoardSnapshot; initialExpanded: string[]; heights?: Record<string, number>; onUi: (a: Action) => Promise<ActionResult> | void; onNew?: () => void; loadConversation?: LoadConversation; /** → Claude on a to-do */ onSendTodo?: (t: Todo) => void;
  /** With this many sessions or fewer, all of them sit open across the screen (owner 7 Dec); 0 turns it off. */ roomyMax?: number }

export function Board({ snapshot, initialExpanded, heights = {}, onUi, onNew = () => {}, loadConversation, roomyMax = 0, onSendTodo = () => {} }: BoardProps) {
  // To do (owner 10 Dec): T opens the drawer; the list lives in the app data and updates from quick capture too.
  const [todoOpen, setTodoOpen] = useState(false);
  useEffect(() => { const open = () => setTodoOpen(true); window.addEventListener('dash:todo-open', open); return () => window.removeEventListener('dash:todo-open', open); }, []);
  const [decOpen, setDecOpen] = useState(false);
  const [todos, setTodos] = useState<Todo[]>([]);
  useEffect(() => { const t = dash()?.todo; if (!t) return; void t.list().then(setTodos); return t.onChange(setTodos); }, []);
  const sections = splitSections(snapshot.sessions);
  // One session open at a time, in place (owner 7 Dec): it grows where it sits and the cards around it fill in.
  const [focused, setFocused] = useState<string | null>(() => initialExpanded[initialExpanded.length - 1] ?? null);
  const [need, setNeed] = useState(0);
  const before = useRef<Map<string, DOMRect> | null>(null);
  // Tiles fill the board (owner: "so much room"); tall tiles show more.
  const mainEl = useRef<HTMLElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  // One page always fits the window at full size (owner 7 Dec: never shrink the cards): a page that would not fit
  // holds one row of cards instead of two.
  // Pages of eight card spots; swipe, ← → or the dots turn them (owner 7 Dec).
  const [page, setPage] = useState(0);
  // The card just closed: the board stays on the page that holds it, so closing never swaps the whole page (7 Dec).
  const [back, setBack] = useState<string | null>(null);
  const sharedRef = useRef(false);
  const promoteRef = useRef<(k: string) => void>(() => {});
  const [sharedOrder, setSharedOrder] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('sharedOrder') || '[]'); } catch { return []; } });
  const dragKey = useRef<string | null>(null);
  // Card headers in the shared screen are drag handles.
  useLayoutEffect(() => { mainEl.current?.querySelectorAll('.page.roomy > .k7 > .xin > .hd').forEach(h => h.setAttribute('draggable', 'true')); });
  // Rows of cards a page holds: two on a tall window, one on a short one (rowsFor).
  const rows = rowsFor(box.height);
  const [dir, setDir] = useState<'' | 'l' | 'r'>('');
  // Cards rise in on first load only. After that, opening and closing move cards around the DOM, and the browser
  // restarts a CSS animation on a moved card, so every card blinked from blank (owner 7 Dec: the board flashed).
  const [booted, setBooted] = useState(false);
  useEffect(() => { const t = setTimeout(() => setBooted(true), 700); return () => clearTimeout(t); }, []);
  useEffect(() => {
    const m = mainEl.current;
    if (!m || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => setBox({ width: m.clientWidth, height: m.clientHeight }));
    ro.observe(m);
    return () => ro.disconnect();
  }, []);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  const [jumping, setJumping] = useState(false);
  const ghosts = useRef<Map<string, Ghost>>(new Map());
  const openFocus = (id: string) => {
    if (sharedRef.current) { promoteRef.current(id); return; } // shared screen: three or five bring it to the top
    if (focused === id) return closeFocus();
    before.current = snap(mainEl.current); ghosts.current = snapGhosts(mainEl.current);
    if (focused) { closeTerminal(focused); onUi({ type: 'ui', id: focused, expanded: false }); }
    setNeed(0); setFocused(id); onUi({ type: 'ui', id, expanded: true });
  };
  const closeFocus = () => {
    if (!focused) return;
    before.current = snap(mainEl.current); ghosts.current = snapGhosts(mainEl.current);
    closeTerminal(focused); onUi({ type: 'ui', id: focused, expanded: false });
    setBack(focused); setFocused(null);
  };
  // FLIP after the layout change: the open card grows from its old box, the others slide to their new places.
  // Sessions coming or going change the layout too (owner 7 Dec: a fifth session made the corners jump to the board with
  // no animation): every render remembers where the cards were, and a changed layout plays from there (no copies).
  const lastRects = useRef<Map<string, DOMRect> | null>(null);
  const lastSig = useRef('');
  const lastPg = useRef(-1);
  useLayoutEffect(() => {
    const b = before.current;
    const sig = Array.from(mainEl.current?.querySelectorAll<HTMLElement>('.k7[data-key]') ?? []).map(e => e.dataset.key + (e.classList.contains('xp') ? '+' : '')).join(',');
    if (b) {
      before.current = null;
      play(mainEl.current, b, undefined, ghosts.current); ghosts.current = new Map();
    } else if (lastRects.current && lastSig.current && sig !== lastSig.current && lastPg.current === pg) play(mainEl.current, lastRects.current);
    // A page turn has its own slide: the cards' fade-in on top of it left the board blank for a moment (8 Dec).
    lastSig.current = sig; lastPg.current = pg;
    // Where each card is laid out, without the slide it may be part-way through.
    const now = new Map<string, DOMRect>();
    mainEl.current?.querySelectorAll<HTMLElement>('.k7[data-key]').forEach(el => {
      const r = el.getBoundingClientRect(), t = getComputedStyle(el).transform;
      const m = t && t !== 'none' && typeof DOMMatrix === 'function' ? new DOMMatrix(t) : null;
      now.set(el.dataset.key!, m ? new DOMRect(r.left - m.m41, r.top - m.m42, r.width, r.height) : r);
    });
    lastRects.current = now;
    // No scrollIntoView: the board never scrolls now, and it only nudged the page after the animation (7 Dec).
  });
  const [darrow, setDarrow] = useState(false);
  // Away when the app starts (it restarted overnight): straight to the away screen.
  useEffect(() => { void (window as any).dash?.away?.state?.().then((s: unknown) => { if (s) setDarrow(true); }).catch(() => {}); }, []);
  const [allOpen, setAllOpen] = useState(false);
  const cardEl = (k: string) => document.querySelector(`.k7[data-key="${CSS.escape(k)}"]`) as HTMLElement | null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Darrow's screen is on top: Esc returns to the board, every other key is his.
      if (allOpen) return; // its own keys
      if (darrow) return; // the away screen has its own keys (Esc returns, except while away)
      // A row open in the Decisions drawer takes the first Esc (it folds itself).
      if (e.key === 'Escape' && document.querySelector('aside.dec .ti.open')) return;
      const el = document.activeElement;
      const cmd = routeKey({ key: e.key, meta: e.metaKey, alt: e.altKey, shift: e.shiftKey }, focusOf(el));
      if (!cmd) return;
      e.preventDefault(); e.stopPropagation();
      const focusedKey = (el?.closest('.k7') as HTMLElement | null)?.dataset.key;
      if (cmd === 'todo') setTodoOpen(x => !x);
      else if (cmd === 'decisions') setDecOpen(x => !x);
      else if (decOpen && cmd === 'collapseLast') setDecOpen(false);
      else if (todoOpen && cmd === 'collapseLast') setTodoOpen(false);
      else if (cmd === 'blur') (el as HTMLElement | null)?.blur?.();
      else if (cmd === 'new') onNew();
      else if (cmd === 'all') setAllOpen(true);
      else if (cmd === 'jump') setJumping(true);
      else if (cmd === 'collapse' || cmd === 'collapseLast') closeFocus();
      else if (cmd === 'nextPage') go(pg + 1);
      else if (cmd === 'prevPage') go(pg - 1);
      else if (cmd === 'closeFocused' && focusedKey) {
        const s = snapshot.sessions.find(x => key(x) === focusedKey);
        if (s?.state === 'ready') void act({ type: 'close', id: s.id, force: false });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  const [confirm, setConfirm] = useState<{ id: string; name: string; failed: string[] } | null>(null);
  const [undo, setUndo] = useState<{ ids: string[]; name: string; left?: string[] } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const act = async (a: Action) => {
    const r = await onUi(a);
    if (a.type === 'close' && (!r || r.ok)) {
      const s = snapshot.sessions.find(x => x.id === a.id);
      if (undoTimer.current) clearTimeout(undoTimer.current);
      // Closing an overseer closed its team too (8 Dec): Undo reopens them all.
      const ids = r && r.ok && r.closed?.length ? r.closed : [a.id];
      const more = ids.length - 1;
      const name = (s?.name || s?.project || 'session') + (more ? ` and ${more} worker${more > 1 ? 's' : ''}` : '');
      setUndo({ ids, name, ...(r && r.ok && r.left?.length ? { left: r.left } : {}) });
      undoTimer.current = setTimeout(() => setUndo(null), 8000);
    }
    if (r && !r.ok && r.reason === 'checks' && a.type === 'close') {
      const s = snapshot.sessions.find(x => x.id === a.id);
      setConfirm({ id: a.id, name: s?.name || s?.project || a.id, failed: r.failed ?? [] });
    }
    return r;
  };
  const key = (s: Session) => s.tmuxName ?? s.id;
  // A clicked notification opens its session, as the Needs you list does; one already open stays open (owner 10 Dec).
  const openRef = useRef<(id: string) => void>(() => {});
  openRef.current = id => { const s = snapshot.sessions.find(x => x.id === id); if (!s) return; setDarrow(false); setAllOpen(false); if (focused !== key(s)) openFocus(key(s)); };
  useEffect(() => dash()?.onOpen?.(id => openRef.current(id)), []);
  const names: Record<string, string> = Object.fromEntries(snapshot.sessions.map(s => [s.id, displayName(s)])); // the cards' names (9 Dec)
  const order = [...sections.groups.flatMap(g => [...(g.lead ? [g.lead] : []), ...g.members]), ...sections.other];
  // Eight sessions a page whether or not one is open, so opening a card never moves cards to another page.
  // Columns per section (four until the window is measured); pages split by rows, see paginateRows.
  const secCols = (sec: string) => (box.width > 0 ? colsFor(box.width - (sec === OTHER ? 4 : 38)) : 4);
  const items = [
    ...sections.groups.flatMap(g => [...(g.lead ? [g.lead] : []), ...g.members].map(m => ({ key: key(m), section: g.name }))),
    ...sections.other.map(m => ({ key: key(m), section: OTHER })),
  ];
  const pageOpts = { cols: secCols, rows, open: focused ?? undefined };
  const pages = paginateRows(items, pageOpts);
  const backAt = back && !focused ? pages.findIndex(p => p.includes(back)) : -1;
  const pg = backAt >= 0 ? backAt : Math.min(page, pages.length - 1);
  useEffect(() => { if (back) { if (pg !== page) setPage(pg); setBack(null); } }, [back]);
  const onPage = new Set(pages[pg]);
  // Each section's share of the window is the card rows it uses, so every card row is the same height.
  const secRows = sectionRows(items.filter(i => onPage.has(i.key)), pageOpts);
  const usedRows = [...secRows.values()].reduce((a, b) => a + b, 0);
  // A card open when the page turns closes first, then the page turns once it has shrunk back (owner 8 Dec: it stayed
  // open behind the turn). Every way of turning (swipe, arrows, dots, keys) comes through here.
  // A card open when the page turns (owner 8 Dec: it stayed open behind the turn, then shrinking first and turning after
  // looked clanky): it closes and the next page of the closed board slides in, one move like any page turn. When the
  // closed board has no page that way, it just closes with its usual animation. Swipe, arrows, dots and keys all come here.
  const go = (n: number) => {
    if (focused) {
      const closed = paginateRows(items, { ...pageOpts, open: undefined });
      const cur = closed.findIndex(p => p.includes(focused));
      if (n === pg) return;
      const t = Math.max(0, Math.min(closed.length - 1, cur + (n - pg)));
      if (t === cur) { closeFocus(); return; }
      closeTerminal(focused); onUi({ type: 'ui', id: focused, expanded: false });
      setFocused(null); setDir(t > cur ? 'r' : 'l'); setPage(t);
      return;
    }
    const t = Math.max(0, Math.min(pages.length - 1, n));
    if (t !== pg) { setDir(t > pg ? 'r' : 'l'); setPage(t); }
  };
  // Opening a session from Needs you or Jump turns to its page.
  // Following the open card to its page is not a page turn: no slide, so the board never fades in from blank under the
  // opening card (owner 7 Dec: open and close flashed). The cards' own animation carries the change.
  useEffect(() => { if (!focused) return; const i = pages.findIndex(p => p.includes(focused)); if (i >= 0 && i !== pg) { setDir(''); setPage(i); } }, [focused]);
  // Two-finger swipe sideways on the trackpad turns the page; one turn per swipe.
  const swipe = useRef({ dx: 0, until: 0 });
  const onWheel = (e: WheelEvent) => {
    if (pages.length < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.5) return;
    // A sideways scroll inside something that scrolls sideways (a wide code block) is that element's, not a page turn.
    for (let el = e.target as HTMLElement | null; el && el !== e.currentTarget; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return;
    const now = Date.now(), w = swipe.current;
    if (now < w.until) return;
    w.dx += e.deltaX;
    if (Math.abs(w.dx) > 90) { go(pg + (w.dx > 0 ? 1 : -1)); w.dx = 0; w.until = now + 700; }
  };
  const cardFor = (s: Session, open: boolean, style?: Record<string, string>, onNeed?: (h: number) => void, onToggle = () => openFocus(key(s)), shared = false) => (
    <Card key={key(s)} session={s} now={now} open={open} style={style as any} onNeed={onNeed} shared={shared}
      onToggle={onToggle} onAct={act} lock={snapshot.lock} names={names} loadConversation={loadConversation}
      team={s.role === 'lead' && s.group ? snapshot.sessions.filter(t => t.group === s.group && t !== s && !t.closedAt && !t.ended) : undefined} />
  );
  /** One grid of cards; the open one gets its cell span, the rest flow around it. */
  const grid = (list: Session[], width: number) => {
    const cols = colsFor(width);
    const i = list.findIndex(s => key(s) === focused);
    const p = i >= 0 ? placeOpen(i, cols, list.length) : null;
    const style = p ? openStyle(p, { alone: !hasNeighbour(p.row, list.length, cols, p.span), height: openHeight(need, box.height) }) : undefined;
    return list.map((s, j) => cardFor(s, j === i, j === i ? style : undefined, j === i ? (h => { if (Math.abs(h - need) > 8) setNeed(h); }) : undefined));
  };
  // One or two sessions: no board to arrange, so each sits open, side by side across the screen (owner 7 Dec).
  // Up to four sessions share the screen open (one whole, two side by side, three or four in the corners). That is open
  // enough: there is no focusing in it (owner 7 Dec).
  const roomy = order.length > 0 && order.length <= roomyMax;
  sharedRef.current = roomy;
  // The shared screen's order is the owner's: drag a card by its header onto another to swap them (owner 7 Dec).
  const shown = roomy ? [...order].sort((x, y) => {
    const i = sharedOrder.indexOf(key(x)), j = sharedOrder.indexOf(key(y));
    return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j);
  }) : order;
  // Three or five: the wide card on top is the focus; clicking another brings it up, swapping with the top (owner 7 Dec).
  const hasTop = shown.length === 3 || shown.length === 5;
  const swap = (from: string, to: string) => {
    const ks = shown.map(key), a = ks.indexOf(from), b = ks.indexOf(to);
    if (a < 0 || b < 0 || a === b) return;
    before.current = snap(mainEl.current); ghosts.current = snapGhosts(mainEl.current); // crossfade the two far moves
    [ks[a], ks[b]] = [ks[b], ks[a]];
    setSharedOrder(ks); try { localStorage.setItem('sharedOrder', JSON.stringify(ks)); } catch { /* private mode */ }
  };
  promoteRef.current = (k: string) => { if (hasTop && shown.length) swap(k, key(shown[0])); };
  const dropOn = (target: string) => {
    const from = dragKey.current; dragKey.current = null;
    if (from) swap(from, target);
  };
  // Five: one along the top, the other four side by side below (owner 7 Dec).
  // Two: one above the other on a big board, side by side on a smaller one (owner 10 Dec).
  const { cols: rc, rows: rr } = roomyGrid(order.length, box.width, box.height);
  const ready = sections.other.filter(s => s.state === 'ready').map(s => s.id);
  const fin = sections.other.filter(isFinished).map(s => s.id);

  return (
    <div class={`app${booted ? ' booted' : ''}${darrow ? ' awayon' : ''}`}>
      <DarrowColumn decisions={snapshot.decisions} onDecisions={() => setDecOpen(true)} today={todos.filter(t => t.list === 'today')} onTodo={() => setTodoOpen(true)} onTick={t => void dash()?.todo?.op({ op: 'remove', id: t.id })} sessions={snapshot.sessions} queues={snapshot.queues} lock={snapshot.lock} needs={sections.needs} onOpen={s => { setDarrow(false); openFocus(key(s)); }} onAct={act} onDarrow={() => setDarrow(true)} />
      {allOpen && <AllTerminals sessions={snapshot.sessions} onClose={() => setAllOpen(false)} />}
      {/* Darrow's screen is the away screen (owner 8 Dec); the board stays mounted underneath, so nothing on it resets. */}
      {darrow && <AwayScreen sessions={snapshot.sessions} needs={sections.needs} forecast={snapshot.forecast} onClose={() => setDarrow(false)}
        onOpen={id => { const s = snapshot.sessions.find(x => x.id === id); if (s) setTimeout(() => openFocus(key(s)), 560); }} />}
      <main class="main" ref={mainEl} onWheel={onWheel} style={{ '--cols': colsFor(box.width - 4), '--tcols': colsFor(box.width - 38) } as any}>
        <TopBar snapshot={snapshot} todoCount={todoView(todos, now).open} onTodo={() => setTodoOpen(x => !x)} onDecisions={() => setDecOpen(x => !x)} onNew={onNew} onJump={() => setJumping(true)} onAct={act} onAll={() => setAllOpen(true)}
          onSupport={() => { const sup = openSupport(snapshot.sessions); if (sup) openFocus(key(sup)); else void act({ type: 'support' }); }} />
        <div class="fit">
        {roomy ? (
          <div class="page roomy" style={{ '--n': order.length, '--c': rc, '--r': rr } as any}
            onDragStart={e => { const k = ((e.target as HTMLElement).closest('.k7') as HTMLElement | null)?.dataset.key; if (k && (e.target as HTMLElement).closest('.hd')) { dragKey.current = k; e.dataTransfer?.setData('text/plain', k); } }}
            onDragOver={e => { if (dragKey.current) e.preventDefault(); }}
            onDrop={e => { const k = ((e.target as HTMLElement).closest('.k7') as HTMLElement | null)?.dataset.key; e.preventDefault(); if (k) dropOn(k); }}
            onDragEnd={() => { dragKey.current = null; }}>
            {/* Five (owner 9 Dec): only the top one is open; the four below are normal cards, as their conversations do not fit. */}
            {shown.map((s, i) => cardFor(s, !(shown.length === 5 && i > 0), undefined, undefined, hasTop && i > 0 ? () => promoteRef.current(key(s)) : () => {}, true))}</div>
        ) : (
        <div class={`page ${dir}`} key={pg}>
        {sections.groups.filter(g => [g.lead, ...g.members].some(m => m && onPage.has(key(m)))).map(g => (
          <div class="sec" key={g.name} style={{ '--rows': secRows.get(g.name) ?? 1 } as any}><TeamFrame key={g.name} name={g.name} lead={g.lead} progress={g.progress} onTalk={() => g.lead && openFocus(key(g.lead))}>
            {grid([...(g.lead ? [g.lead] : []), ...g.members].filter(m => onPage.has(key(m))), box.width - 38)}
          </TeamFrame></div>
        ))}
        {sections.other.some(s => onPage.has(key(s))) && (
          <div class="sec" key={OTHER} style={{ '--rows': secRows.get(OTHER) ?? 1 } as any}><Section title="Other sessions" action={<>
            {ready.length >= 2 && <button class="key" onClick={() => void act({ type: 'closeAllReady', ids: ready })}><kbd>⇧X</kbd>Close all ready ({ready.length})</button>}
            {fin.length >= 2 && <button class="key" title="Sessions with an open question, running helpers or unpushed work are left open" onClick={() => void act({ type: 'closeAllReady', ids: fin })}>Close all finished ({fin.length})</button>}
          </>}>
            {grid(sections.other.filter(s => onPage.has(key(s))), box.width - 4)}
          </Section></div>
        )}
        {snapshot.sessions.length === 0 && <p class="dim2">No sessions in the last day. Start one with N.</p>}
        {/* A page with fewer rows than it holds keeps the space empty, so cards are the same height on every page. */}
        {usedRows < rows && <div class="spare" style={{ '--rows': rows - usedRows } as any} />}
        </div>
        )}
        </div>
        {/* Always there on the board (hidden with one page): its row appearing on open made every card row jump (7 Dec). */}
        {!roomy && (
          <div class={pages.length > 1 ? 'pager' : 'pager none'} aria-hidden={pages.length > 1 ? undefined : 'true'}>
            <button class="key" disabled={pg === 0} onClick={() => go(pg - 1)} aria-label="Previous page">‹</button>
            {pages.map((p, i) => <button class={`dot${i === pg ? ' on' : ''}`} title={`Page ${i + 1}: ${p.length} sessions`} aria-label={`Page ${i + 1}`} onClick={() => go(i)} />)}
            <button class="key" disabled={pg === pages.length - 1} onClick={() => go(pg + 1)} aria-label="Next page">›</button>
            <span>Page {pg + 1} of {pages.length} · {order.length} sessions · swipe or ← →</span>
          </div>
        )}
      </main>
      {undo && (
        <div class="toast" role="status">
          <span>Closed {undo.name}{undo.left ? `; ${undo.left.join(', ')} still working, left open` : ''}</span>
          <button class="key" onClick={() => { const ids = undo.ids; setUndo(null); for (const id of ids) void act({ type: 'reopen', id }); }}>Undo</button>
        </div>
      )}
      {todoOpen && <TodoDrawer todos={todos} now={now} onClose={() => setTodoOpen(false)} onOp={o => void dash()?.todo?.op(o)}
        onSend={t => onSendTodo(t)} />}
      {decOpen && snapshot.decisions && <DecisionsDrawer data={snapshot.decisions} now={now} onClose={() => setDecOpen(false)}
        onAnswer={(id, a) => dash()?.decisions?.answer(id, a)}
        onOpenSession={() => { setDecOpen(false); const s = openDecisions(snapshot.sessions); if (s) openFocus(key(s)); else void act({ type: 'decisions' }); }} />}
      {jumping && (
        <Jump sessions={snapshot.sessions} onClose={() => setJumping(false)} onPick={s => {
          setJumping(false);
          openFocus(key(s));
        }} />
      )}
      {confirm && (
        <Confirm title={`Close ${confirm.name}?`} okLabel="Close anyway" onCancel={() => setConfirm(null)}
          onOk={() => { const id = confirm.id; setConfirm(null); void act({ type: 'close', id, force: true }); }}>
          <p class="dim2">These checks are not done:</p>
          <ul>{confirm.failed.map(f => <li>{f}</li>)}</ul>
        </Confirm>
      )}
    </div>
  );
}
