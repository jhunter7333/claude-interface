// Opening a card in place (owner 7 Dec, round 16): the open card takes two columns in the row it sits in. The other
// cards fill every gap around it in order (grid-auto-flow: dense), so nothing is left hanging. Each closed card spans
// SLOTS rows of the board's grid (one per slot, shared through subgrid), so a row of cards is as tall as its contents.

export const GAP = 18, MIN_W = 520;
export const colsFor = (width: number, minW = MIN_W, gap = GAP) => Math.max(1, Math.floor((width + gap) / (minW + gap)));
/** A page is four columns by two rows (eight sessions, owner 7 Dec) wherever cards of 400 px still fit; fewer when narrow. */
export const pageCols = (width: number) => Math.min(4, colsFor(width, 400));

/** Where the open card goes: in its row, shifted left when it sits in the last column so both columns fit. */
export function placeOpen(index: number, cols: number, count = 2): { col: number; row: number; span: number; rows: number } {
  // Alone in its section: the whole width, so half the page is not left empty (owner 7 Dec).
  if (count <= 1) return { col: 0, row: 0, span: cols, rows: 1 };
  const span = cols >= 2 ? 2 : 1;
  // Four card spots (two by two) when cards can sit beside it (owner 7 Dec); one row when it already fills the width.
  return { col: Math.min(index % cols, cols - span), row: Math.floor(index / cols), span, rows: span < cols ? 2 : 1 };
}

export const SLOTS = 9, OPEN_MIN = 540;

/** Other cards share the open card's row when it leaves columns free and enough cards come before or after it. */
export const hasNeighbour = (row: number, count: number, cols: number, span: number) => span < cols && count >= row * cols + 2;

/** Height for an open card alone in its row: its contents, at least OPEN_MIN, never taller than the view. */
export const openHeight = (need: number, viewH: number) => Math.round(Math.max(OPEN_MIN, Math.min(need || OPEN_MIN, viewH - 40)));

/** Grid placement for the open card. Beside other cards it takes their row's height (contain: size keeps its own
 *  contents from stretching their slots); alone it takes openHeight. */
export function openStyle(p: { col: number; row: number; span: number; rows?: number }, o: { alone: boolean; height: number }): Record<string, string> {
  // Rows of the board are card rows of one fixed height (owner 7 Dec: same size cards, no page scroll); the open card
  // spans its rows and scrolls inside, so it needs no height of its own.
  void o;
  return { gridColumn: `${p.col + 1} / span ${p.span}`, gridRow: `${p.row + 1} / span ${p.rows ?? 1}` };
}

// Eases in and out (owner 7 Dec, twice: moves felt fast and harsh). Ease-out curves start at full speed, which reads as a jolt.
const EASE = 'cubic-bezier(.45,0,.25,1)';
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Every card's box before a change (FLIP: first). */
export function snap(root: HTMLElement | null): Map<string, DOMRect> {
  const m = new Map<string, DOMRect>();
  root?.querySelectorAll<HTMLElement>('.k7[data-key]').forEach(el => m.set(el.dataset.key!, el.getBoundingClientRect()));
  return m;
}

/** A still copy of a card taken just before a change, so it can fade or shrink out where it was (owner 7 Dec). */
export interface Ghost { key: string; el: HTMLElement; rect: DOMRect; scrolls: [number, number][]; open: boolean }
export function snapGhosts(root: HTMLElement | null): Map<string, Ghost> {
  const m = new Map<string, Ghost>();
  root?.querySelectorAll<HTMLElement>('.k7[data-key]').forEach(el => {
    // A copy starts scrolled to the top; note where each scrolled part was so the copy matches what was on screen.
    const scrolls: [number, number][] = [];
    el.querySelectorAll('*').forEach((n, i) => { if ((n as HTMLElement).scrollTop > 0) scrolls.push([i, (n as HTMLElement).scrollTop]); });
    m.set(el.dataset.key!, { key: el.dataset.key!, el: el.cloneNode(true) as HTMLElement, rect: el.getBoundingClientRect(), scrolls, open: el.classList.contains('xp') });
  });
  return m;
}

/** Puts a copy on screen exactly where its card was; it removes itself when its animation ends. */
// Copies of cards that move or leave sit under the opening card (z 3) so it grows over them; only the closing card's copy sits on top.
function mount(g: Ghost, z = 2): HTMLElement {
  const el = g.el, o = g.rect;
  Object.assign(el.style, { position: 'fixed', left: `${o.left}px`, top: `${o.top}px`, width: `${o.width}px`, height: `${o.height}px`, margin: '0', zIndex: String(z), pointerEvents: 'none', boxSizing: 'border-box', animation: 'none', transform: 'none' });
  el.querySelectorAll<HTMLElement>('*').forEach(n => { n.style.animation = 'none'; });
  document.body.appendChild(el);
  const all = el.querySelectorAll('*');
  for (const [i, top] of g.scrolls) if (all[i]) (all[i] as HTMLElement).scrollTop = top;
  return el;
}
const fadeOut = (g: Ghost, ms: number, frames?: Keyframe[], z = 2) => {
  const el = mount(g, z);
  el.animate(frames ?? [{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: EASE, fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
};

/**
 * FLIP: last, invert, play (owner 7 Dec, after a frame-by-frame review). Nothing is ever scaled, and nothing that stays on
 * screen ever blinks out:
 *  - the card that opens is laid out at its new size and revealed outward from its old box;
 *  - the card that closes: its copy shrinks onto the small card's spot and fades while the small card fades in under it;
 *  - a card that shifts a little (even if its size changes) slides from where it was, fully visible;
 *  - a card that moves far fades out where it was while it fades in where it lands (a crossfade, never a blank);
 *  - a card that leaves the page fades out; one that arrives fades in.
 */
export function play(root: HTMLElement | null, before: Map<string, DOMRect>, ms = 420, ghosts: Map<string, Ghost> = new Map()): void {
  if (!root || reduced() || typeof document.body.animate !== 'function') return;
  const here = new Set<string>();
  // One thing at a time (owner 7 Dec: the open card looked like it slid over the others). Opening: the other cards
  // make room first, then the card grows into the space. Closing: the card shrinks first, then the others come back.
  // Several cards can be open at once (the shared screen), so opening/closing is per card: a card that is open now
  // but wasn't, or was open and isn't. Swapping two open cards is neither (owner 7 Dec: it read as a close).
  const openKeys = new Set(Array.from(root.querySelectorAll<HTMLElement>('.k7.xp[data-key]')).map(e => e.dataset.key!));
  // Without copies (a layout change from sessions coming or going) nothing is opening: an open card just moves.
  const opening = ghosts.size > 0 && [...openKeys].some(k => !ghosts.get(k)?.open);
  const closing = [...ghosts.values()].some(g => g.open && !openKeys.has(g.key));
  const gap = ms * 0.55;
  const after = closing ? gap : 0; // when the other cards start
  root.querySelectorAll<HTMLElement>('.k7[data-key]').forEach(el => {
    const key = el.dataset.key!; here.add(key);
    const a = before.get(key), g = ghosts.get(key);
    if (!a) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, delay: after + ms * 0.3, easing: EASE, fill: 'backwards' }); return; }
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const dx = a.left - b.left, dy = a.top - b.top;
    const nowOpen = el.classList.contains('xp');
    if (nowOpen && opening && !g?.open) {
      el.style.zIndex = '3';
      const from = `inset(${Math.max(0, a.top - b.top)}px ${Math.max(0, b.right - a.right)}px ${Math.max(0, b.bottom - a.bottom)}px ${Math.max(0, a.left - b.left)}px)`;
      const delay = after + gap;
      el.animate([{ clipPath: from }, { clipPath: 'inset(0px 0px 0px 0px)' }], { duration: ms, delay, easing: EASE, fill: 'backwards' })
        .finished.then(() => { el.style.zIndex = ''; }, () => { el.style.zIndex = ''; });
      if (g) {
        // Owner 8 Dec: the open layout showed cut off in the small box before anything moved. The small card's copy
        // stays on top, whole, while the others make room; as the card grows out of the box, the copy fades into it.
        // The card is whole underneath before the copy lets go, so the hand-over never dims (as when closing).
        const hold = delay + ms * 0.15, total = delay + ms * 0.6;
        fadeOut(g, total, [{ opacity: 1 }, { opacity: 1, offset: hold / total }, { opacity: 0 }], 4);
      }
    } else if (!nowOpen && g?.open) {
      const to = `inset(${Math.max(0, b.top - a.top)}px ${Math.max(0, a.right - b.right)}px ${Math.max(0, a.bottom - b.bottom)}px ${Math.max(0, b.left - a.left)}px)`;
      // The copy shrinks at full strength onto the small card (already in place under it), then fades into it: never a dip.
      fadeOut(g, ms * 1.15, [{ clipPath: 'inset(0px 0px 0px 0px)', opacity: 1 }, { clipPath: to, opacity: 1, offset: 0.78 }, { clipPath: to, opacity: 0 }], 50);
    } else if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
      return; // stayed put (a size change alone just reflows)
    } else if (Math.hypot(dx, dy) <= 160 || !g) {
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: ms, delay: after, easing: EASE, fill: 'backwards' });
    } else if (b.width * b.height >= a.width * a.height) {
      // A far move into a bigger spot: the card itself travels there, cropped to its old size, and its edges grow out
      // as it lands. One card's text never sits over another's (owner 7 Dec: the crossfade flashed).
      const crop = `inset(0px ${Math.max(0, b.width - a.width)}px ${Math.max(0, b.height - a.height)}px 0px)`;
      el.style.zIndex = '3';
      el.animate([{ transform: `translate(${dx}px, ${dy}px)`, clipPath: crop }, { transform: 'none', clipPath: 'inset(0px 0px 0px 0px)' }], { duration: ms, delay: after, easing: EASE, fill: 'backwards' })
        .finished.then(() => { el.style.zIndex = ''; }, () => { el.style.zIndex = ''; });
    } else {
      // Into a smaller spot: its old copy travels and shrinks onto the card (waiting hidden underneath), then hands over.
      const crop = `inset(0px ${Math.max(0, a.width - b.width)}px ${Math.max(0, a.height - b.height)}px 0px)`;
      const there = `translate(${-dx}px, ${-dy}px)`;
      fadeOut(g, ms + after, [{ transform: 'none', clipPath: 'inset(0px 0px 0px 0px)', opacity: 1 }, { transform: 'none', clipPath: 'inset(0px 0px 0px 0px)', opacity: 1, offset: after / (ms + after) },
        { transform: there, clipPath: crop, opacity: 1, offset: (after + ms * 0.9) / (ms + after) }, { transform: there, clipPath: crop, opacity: 0 }]);
      // Fully in underneath before the copy (on top) lets go, so the hand-over never dips.
      el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1, offset: 0.8 }, { opacity: 1 }], { duration: ms + after, easing: 'linear', fill: 'backwards' });
    }
  });
  for (const [key, g] of ghosts) if (!here.has(key)) fadeOut(g, ms * 0.6);
}

export const PAGE_SPOTS = 8;

/** Pages of up to PAGE_SPOTS card spots in board order (owner 7 Dec); a card's weight is the spots it takes (open = 4). */
export function paginate(keys: string[], weight: (k: string) => number, size = PAGE_SPOTS): string[][] {
  const pages: string[][] = [[]];
  let used = 0;
  for (const k of keys) {
    const w = Math.min(size, Math.max(1, weight(k)));
    if (used + w > size && pages[pages.length - 1].length) { pages.push([]); used = 0; }
    pages[pages.length - 1].push(k); used += w;
  }
  return pages;
}

/**
 * Pages that fit `rows` rows of cards (owner 7 Dec). Each section starts its own row; an open card is two by two
 * (two rows of its section) when there are two rows and three or more columns, else it gets a page to itself.
 * The split depends only on the sessions, the window and which card is open, never on the page being shown.
 */
export function paginateRows(items: { key: string; section: string }[], o: { cols: (section: string) => number; rows: number; open?: string }): string[][] {
  const pages: { key: string; section: string }[][] = [[]];
  const big = (section: string) => o.rows >= 2 && o.cols(section) >= 3;
  const rowsOf = (page: { key: string; section: string }[]) => [...sectionRows(page, o).values()].reduce((a, b) => a + b, 0);
  for (const it of items) {
    const cur = pages[pages.length - 1];
    const alone = it.key === o.open && !big(it.section);
    if (cur.length && (alone || cur.some(c => c.key === o.open && !big(c.section)) || rowsOf([...cur, it]) > o.rows)) pages.push([]);
    pages[pages.length - 1].push(it);
  }
  return pages.map(p => p.map(i => i.key));
}

/** Rows of cards a page holds, from the board's height alone (two rows of cards of a readable height need about
 *  1000 px); 0 (not measured yet) counts as tall. Content never changes it, so pages do not jump as summaries grow. */
/** The shared screen's grid for 1 to 5 open sessions (owner 7 Dec). Two sit one above the other on a big board (owner 10 Dec:
 *  side by side on a big screen gave two tall, narrow halves), and side by side where stacked halves would be too short. */
export function roomyGrid(n: number, width: number, height: number): { cols: number; rows: number } {
  if (n === 2 && width >= 1800 && height >= 1000) return { cols: 1, rows: 2 };
  if (n <= 2) return { cols: n, rows: 1 };
  return { cols: n === 5 ? 4 : 2, rows: 2 };
}
export const rowsFor = (height: number) => (height === 0 || height >= 1000 ? 2 : 1);

/** Card rows each section takes on a page: its spots over its columns, and two rows round an open two-by-two card. */
export function sectionRows(page: { key: string; section: string }[], o: { cols: (section: string) => number; rows: number; open?: string }): Map<string, number> {
  const spots = new Map<string, number>();
  let openIn = '';
  for (const it of page) {
    const big = it.key === o.open && o.rows >= 2 && o.cols(it.section) >= 3;
    if (it.key === o.open) openIn = it.section;
    spots.set(it.section, (spots.get(it.section) ?? 0) + (big ? 4 : 1));
  }
  const out = new Map<string, number>();
  for (const [sec, n] of spots) out.set(sec, Math.max(1, Math.ceil(n / o.cols(sec)), sec === openIn && o.rows >= 2 && o.cols(sec) >= 3 ? 2 : 0));
  return out;
}
