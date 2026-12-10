import { useLayoutEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';

const EASE = 'cubic-bezier(.45,0,.25,1)';
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Items in a list slide to their new place instead of jumping when something above them comes or goes
 * (owner 7 Dec: the Needs you list and the open card's panels jumped when a sent message landed).
 * Positions are measured inside the container, so scrolling or the container itself moving never counts;
 * a change of the container's width (text rewrapping) is not animated either.
 */
export function useSlide(ref: RefObject<HTMLElement | null>, selector: string, ms = 320): void {
  const last = useRef<{ w: number; at: Map<Element, number> }>({ w: 0, at: new Map() });
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const box = root.getBoundingClientRect();
    // Where each item is laid out, without a slide it may be part-way through (8 Dec: a second render mid-slide read the
    // slide's own offset as a move and started a new slide from the wrong side, so panels dipped and came back).
    const shift = new Map<Element, number>();
    const at = new Map<Element, number>();
    root.querySelectorAll(selector).forEach(el => {
      const t = typeof getComputedStyle === 'function' ? getComputedStyle(el).transform : 'none';
      const off = t && t !== 'none' && typeof DOMMatrix === 'function' ? new DOMMatrix(t).m42 : 0;
      shift.set(el, off);
      at.set(el, el.getBoundingClientRect().top - off - box.top + root.scrollTop);
    });
    const prev = last.current;
    if (prev.w === box.width && !reduced()) {
      const sliding = new Set<Element>();
      for (const [el, y] of at) {
        const was = prev.at.get(el);
        if (was == null || Math.abs(was - y) < 1 || typeof (el as HTMLElement).animate !== 'function') continue;
        // A real move: carry on from where it is on screen now, one slide at a time.
        const dy = was - y + (shift.get(el) ?? 0);
        (el as HTMLElement).getAnimations?.().forEach(x => { if ((x as Animation & { id?: string }).id === 'slide') x.cancel(); });
        if (Math.abs(dy) >= 1 && Math.abs(dy) < 600)
          { (el as HTMLElement).animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: ms, easing: EASE, id: 'slide' }); sliding.add(el); }
      }
      // The panel that grew stays on top, so the ones it pushes slide out from under it rather than over its new rows.
      if (sliding.size) for (const el of at.keys()) if (!sliding.has(el)) {
        const h = el as HTMLElement;
        h.style.position = 'relative'; h.style.zIndex = '1';
        setTimeout(() => { h.style.position = ''; h.style.zIndex = ''; }, ms + 20);
      }
    }
    last.current = { w: box.width, at };
  });
}

/**
 * Only new items animate, fading in where they land; nothing that merely moves slides (owner 7 Dec: in the left
 * column the sliding pieces overlapped each other). The first render shows everything as it is.
 */
export function useEnter(ref: RefObject<HTMLElement | null>, selector: string, ms = 280): void {
  const seen = useRef<WeakSet<Element> | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const first = seen.current == null;
    const s = (seen.current ??= new WeakSet());
    root.querySelectorAll(selector).forEach(el => {
      if (s.has(el)) return;
      s.add(el);
      if (!first && !reduced() && typeof (el as HTMLElement).animate === 'function')
        (el as HTMLElement).animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: ms, easing: EASE });
    });
  });
}
