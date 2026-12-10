import { useLayoutEffect, useRef } from 'preact/hooks';

/** A reply box that grows with what's in it up to `max` px, then scrolls; Enter sends, Shift+Enter is a new line.
 *  Owner 7 Dec: a long paste looked cut off in a two-line box, and a one-line field dropped its line breaks.
 *  Sending lets go of the keyboard (owner 8 Dec): Esc and the arrows then work on the board straight away. */
export function Grow({ value, onValue, onSend, max = 260, placeholder, class: cls = '', onPaste }: { value: string; onValue: (v: string) => void; onSend: () => void; max?: number; placeholder?: string; class?: string; onPaste?: (e: ClipboardEvent) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(max, el.scrollHeight + 2)}px`;
    el.style.overflowY = el.scrollHeight + 2 > max ? 'auto' : 'hidden';
  }, [value, max]);
  return <textarea ref={ref} class={cls} rows={1} placeholder={placeholder} value={value} onPaste={onPaste}
    onInput={e => onValue((e.target as HTMLTextAreaElement).value)}
    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); onSend(); (e.currentTarget as HTMLTextAreaElement).blur(); } }} />;
}

