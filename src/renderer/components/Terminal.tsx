import { useEffect, useRef, useState } from 'preact/hooks';

/** The title each terminal's program sets (Claude Code puts its spinner text there; spec 9 parity). */
const titles = new Map<string, string>();
const titleSubs = new Map<string, Set<(t: string) => void>>();
export function setTermTitle(id: string, t: string): void { titles.set(id, t); titleSubs.get(id)?.forEach(f => f(t)); }
export function useTermTitle(id: string | null): string {
  const [t, setT] = useState(id ? titles.get(id) ?? '' : '');
  useEffect(() => {
    if (!id) return;
    setT(titles.get(id) ?? '');
    const subs = titleSubs.get(id) ?? new Set();
    titleSubs.set(id, subs); subs.add(setT);
    return () => { subs.delete(setT); };
  }, [id]);
  return t;
}
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import '@xterm/xterm/css/xterm.css';
import { dash } from '../store';

/** App palette (owner, 6 Dec): reads as part of the card — card background, muted greys, colour only where it means something. */
export const THEME = {
  background: '#0e0e0e', foreground: '#d6d6d6', cursor: '#d6d6d6', cursorAccent: '#0e0e0e', selectionBackground: '#2e2e2e',
  black: '#0b0b0b', red: '#d46a6a', green: '#7fb07f', yellow: '#c9a35e', blue: '#8fa3b8', magenta: '#a99bbd', cyan: '#8fb3b3', white: '#bdbdbd',
  brightBlack: '#5a5a5a', brightRed: '#e07f7f', brightGreen: '#93c193', brightYellow: '#d6b273', brightBlue: '#a3b5c7', brightMagenta: '#b9adcb', brightCyan: '#a3c2c2', brightWhite: '#eeeeee',
};

interface Live { host: HTMLDivElement; term: XTerm; fit: FitAddon; off: (() => void)[]; focused: boolean; drawn: boolean; opened: boolean }

const FONT = '"JetBrainsMono Nerd Font", "JetBrains Mono", Menlo, monospace';
/** Could cols x rows really fit a box this size? Letters at 13 px are about 8 px wide and 17 px tall; a size that needs
 *  under 6 x 12 px each was measured before the page or the font was ready (8 Dec: 200x50 in a 1512-wide window put the
 *  input box out of sight and garbled the rest). */
export const plausible = (cols: number, rows: number, w: number, h: number) =>
  cols >= 40 && rows >= 10 && w > 0 && h > 0 && w / cols >= 6 && h / rows >= 12;

/** Open the terminal only once its box is on the page, so it measures its letters properly (8 Dec: opened off the page it
 *  stayed black until scrolled and fitted to a size far too big). Measures again once the font has loaded. */
function ensureOpen(l: Live, refit: () => void): boolean {
  if (l.opened) return true;
  if (!l.host.isConnected) return false;
  l.term.open(l.host);
  // A lost graphics context falls back to the plain renderer, which must redraw at once (owner 7 Dec: garbled text stayed up).
  try { const gl = new WebglAddon(); gl.onContextLoss(() => { gl.dispose(); repaint(l.term); }); l.term.loadAddon(gl); } catch { /* DOM renderer */ }
  l.opened = true;
  // A changed font list makes xterm measure its letters again (same font, now loaded).
  void document.fonts?.ready.then(() => { l.term.options.fontFamily = FONT + ', ui-monospace'; refit(); repaint(l.term); });
  return true;
}
/** xterm instances live outside the component tree, keyed by session id, so re-renders and section moves never lose scrollback. */
const live = new Map<string, Live>();

export const shellQuote = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`;

/** Rebuild the letter cache and redraw every row. The graphics renderer caches letters for one screen sharpness, so after
 *  moving between the laptop and a monitor, or sleep, text showed garbled and overlapping until something redrew it. */
export function repaint(term: { rows: number; refresh(a: number, b: number): void; clearTextureAtlas?(): void }): void {
  try { term.clearTextureAtlas?.(); term.refresh(0, Math.max(0, term.rows - 1)); } catch { /* disposed */ }
}
let watchingScreen = false;
/** Screen sharpness changes (laptop to monitor) and coming back from sleep or another app: repaint every terminal. */
function watchScreen(): void {
  if (watchingScreen || typeof window === 'undefined' || !window.matchMedia) return;
  watchingScreen = true;
  const all = () => live.forEach(l => repaint(l.term));
  const arm = () => window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => { all(); arm(); }, { once: true });
  arm();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) all(); });
  window.addEventListener('focus', all);
}

function open(id: string): Live {
  watchScreen();
  const existing = live.get(id);
  if (existing) return existing;
  const host = document.createElement('div');
  host.className = 'term-host';
  const term = new XTerm({
    fontFamily: FONT, fontSize: 13,
    cursorStyle: 'bar', cursorBlink: false, macOptionIsMeta: true, allowProposedApi: true, theme: THEME, scrollback: 50_000,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const api = dash();
  const off: (() => void)[] = [];
  const d1 = term.onData(d => api?.term.input(id, d));
  const d3 = term.onTitleChange?.(t => setTermTitle(id, t.trim()));
  if (d3) off.push(() => d3.dispose());
  const d2 = term.onSelectionChange(() => { const s = term.getSelection(); if (s) void navigator.clipboard?.writeText(s); });
  off.push(() => d1.dispose(), () => d2.dispose());
  if (api) off.push(api.term.onData(id, d => term.write(d)));
  host.addEventListener('dragover', e => e.preventDefault());
  host.addEventListener('drop', e => {
    e.preventDefault();
    const paths = Array.from(e.dataTransfer?.files ?? []).map(f => api?.pathForFile(f) || f.name);
    if (paths.length) api?.term.input(id, paths.map(shellQuote).join(' ') + ' ');
  });
  const l: Live = { host, term, fit, off, focused: false, drawn: false, opened: false };
  // Remember focus across re-parenting: a blur while the host is detached (card moving section) is not a real blur.
  host.addEventListener('focusin', () => { l.focused = true; });
  host.addEventListener('focusout', () => { queueMicrotask(() => { if (host.isConnected && !host.contains(document.activeElement)) l.focused = false; }); });
  live.set(id, l);
  return l;
}

/** Collapse: drop the tmux client and the xterm (the tmux session keeps running). */
export function closeTerminal(id: string): void {
  const l = live.get(id);
  if (!l) return;
  l.off.forEach(f => f()); l.term.dispose(); l.host.remove(); live.delete(id);
  dash()?.term.detach(id);
}

/** Places showing a session's terminal, newest last. One xterm per session moves between them: when the newest place
 *  goes (say All terminals closes), the terminal goes back to the one before (spec 7.5). */
const places = new Map<string, { box: HTMLDivElement; claim: () => void }[]>();

export function Terminal({ sessionId, height, onHeight }: { sessionId: string; height: number; onHeight?: (h: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const l = open(sessionId);
    const me = { box: box.current!, claim: () => { me.box.appendChild(l.host); refit(); } };
    places.set(sessionId, [...(places.get(sessionId) ?? []), me]);
    box.current!.appendChild(l.host);
    if (l.focused && !l.host.contains(document.activeElement)) l.term.focus();
    // Attach only once the terminal has its real size (owner 7 Dec): attached while hidden it drew the first screen at
    // the wrong size and kept the leftovers. Attach is a no-op when already attached, so the size always follows.
    const refit = () => {
      if (!ensureOpen(l, refit)) return;
      // Check the size before resizing anything: hidden, the box measures nothing, and squeezing the terminal then left
      // its picture pushed up when the tab came back (8 Dec: input box at the top, blank below).
      let d: { cols: number; rows: number } | undefined;
      try { d = l.fit.proposeDimensions?.(); } catch { return; /* not laid out yet */ }
      const b = me.box.getBoundingClientRect();
      if (!d || !plausible(d.cols, d.rows, b.width, b.height)) return; // hidden, mid-animation, or measured too early
      if (d.cols !== l.term.cols || d.rows !== l.term.rows) l.term.resize(d.cols, d.rows);
      const { cols, rows } = l.term;
      // A new xterm asks for a fresh client once, so tmux sends it the whole screen.
      void dash()?.term.attach(sessionId, cols, rows, !l.drawn);
      l.drawn = true;
      dash()?.term.resize(sessionId, cols, rows);
    };
    refit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refit) : null;
    ro?.observe(box.current!);
    return () => {
      ro?.disconnect();
      const rest = (places.get(sessionId) ?? []).filter(p => p !== me);
      places.set(sessionId, rest);
      const back = rest[rest.length - 1];
      if (back && me.box.contains(l.host) && back.box.isConnected) back.claim();
    };
  }, [sessionId]);

  const drag = (e: MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY, startH = height;
    let h = startH;
    const move = (m: MouseEvent) => { h = Math.max(320, startH + m.clientY - startY); box.current!.style.height = `${h}px`; };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); onHeight?.(h); };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  };
  return (
    <>
      <div class="term" ref={box} style={{ height: `${height}px` }} />
      <div class="drag" onMouseDown={drag} />
    </>
  );
}
