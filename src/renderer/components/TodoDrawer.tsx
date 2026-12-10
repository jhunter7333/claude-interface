import { notesIndent, notesTyped } from '../../shared/notes';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Todo, TodoList, TodoOp } from '../../shared/types';
import { todoView, TODAY_MAX } from '../../shared/todos';
import { dash } from '../store';


/** "- " lines are dot points; the first plain line is the title. */
/** A to-do's text: the first line, then "- " lines as dot points (sub-points when indented). Also used by Today's 3 in the corner. */
export function Text({ text }: { text: string }) {
  const lines = text.split('\n');
  return <span class="tx">{lines.map((l, i) => {
    const m = /^(\s*)[-*•]\s+(.*)$/.exec(l);
    if (m) return <span class={`pt${m[1].length >= 2 ? ' sub' : ''}`} key={i}>{m[2]}</span>;
    return l.trim() ? <span class={i === 0 ? 'ttl' : 'ln'} key={i}>{l}</span> : null;
  })}</span>;
}

/** A text box that grows; Enter saves, Shift+Enter adds a line, and "- " starts a dot point. Tab indents a dot point. */
function Editor({ value, placeholder, onSave, onCancel, keepOpen }: { value: string; placeholder?: string; onSave: (t: string) => void; onCancel?: () => void; keepOpen?: boolean }) {
  const [v, setV] = useState(value);
  const el = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const t = el.current; if (t) { t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; } }, [v]);
  useEffect(() => { if (!keepOpen) { el.current?.focus(); el.current?.setSelectionRange(v.length, v.length); } }, []);
  const key = (e: KeyboardEvent) => {
    const t = e.target as HTMLTextAreaElement;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (v.trim()) { onSave(v); if (keepOpen) setV(''); } return; }
    if (e.key === 'Enter' && e.shiftKey) { // carry a dot point onto the new line
      const start = v.lastIndexOf('\n', t.selectionStart - 1) + 1; const m = /^(\s*[-*•]\s+)/.exec(v.slice(start));
      if (m) { e.preventDefault(); const at = t.selectionStart; const nv = `${v.slice(0, at)}\n${m[1]}${v.slice(at)}`; setV(nv); requestAnimationFrame(() => t.setSelectionRange(at + 1 + m[1].length, at + 1 + m[1].length)); }
      return;
    }
    if (e.key === 'Tab') {
      const start = v.lastIndexOf('\n', t.selectionStart - 1) + 1;
      if (/^\s*[-*•]\s/.test(v.slice(start))) { e.preventDefault(); const at = t.selectionStart; const nv = e.shiftKey ? v.slice(0, start) + v.slice(start).replace(/^ {1,2}/, '') : `${v.slice(0, start)}  ${v.slice(start)}`; setV(nv); requestAnimationFrame(() => { const p = Math.max(start, at + (e.shiftKey ? nv.length - v.length : 2)); t.setSelectionRange(p, p); }); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (onCancel) onCancel(); else t.blur(); }
  };
  return <textarea ref={el} class="ed" rows={1} placeholder={placeholder} value={v} onInput={e => setV((e.target as HTMLTextAreaElement).value)} onKeyDown={key} onBlur={() => { if (!keepOpen && onCancel) { if (v.trim() && v !== value) onSave(v); else onCancel(); } }} />;
}

export interface TodoDrawerProps { todos: Todo[]; now: number; onOp: (o: TodoOp) => void; onSend: (t: Todo) => void; onClose: () => void }

/** Free notes under the list (owner 10 Dec): anything that isn't a to-do. Saves as you type; the phone and Mac stay in step. */
function Notes() {
  const api = dash()?.todo;
  const [v, setV] = useState<string | null>(null);
  const el = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saved, setSaved] = useState(true);
  useEffect(() => { if (!api) { setV(''); return; } void api.notes().then(setV); return api.onNotes(t => { if (!timer.current) setV(t); }); }, []);
  useEffect(() => { const t = el.current; if (t) { t.style.height = '0'; t.style.height = `${Math.max(90, t.scrollHeight)}px`; } }, [v]);
  const change = (t: string) => {
    setV(t); setSaved(false);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void api?.setNotes(t).then(() => setSaved(true)); }, 400);
  };
  // Dot points as you type (owner 10 Dec): "- " becomes •, Enter carries it on, Tab / Shift+Tab move it in and out.
  const put = (t: HTMLTextAreaElement, r: { v: string; caret: number }) => { t.value = r.v; t.setSelectionRange(r.caret, r.caret); change(r.v); };
  if (v === null) return null;
  return <div class="notes"><textarea ref={el} class="ed" placeholder="Anything: thoughts, links, names, numbers… Start a line with - for dot points" value={v}
    onInput={e => { const t = e.target as HTMLTextAreaElement, ie = e as unknown as InputEvent; const r = notesTyped(t.value, t.selectionStart, ie.inputType, ie.data); if (r) put(t, r); else change(t.value); }}
    onKeyDown={e => {
      const t = e.target as HTMLTextAreaElement;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); t.blur(); }
      else if (e.key === 'Tab') { const r = notesIndent(t.value, t.selectionStart, e.shiftKey); if (r) { e.preventDefault(); put(t, r); } }
    }} /><span class="lbl st">{saved ? 'saved' : 'saving…'}</span></div>;
}

/** To do, layout C (owner 10 Dec): today's 3 at the top, an inbox, then free notes. Ticking deletes, with Undo. Drag items between lists. */
export function TodoDrawer({ todos, now, onOp, onSend, onClose }: TodoDrawerProps) {
  const v = todoView(todos, now);
  const [editing, setEditing] = useState<string | null>(null);
  const [over, setOver] = useState<TodoList | null>(null);
  const drag = useRef<string | null>(null);
  const [undo, setUndo] = useState<{ todo: Todo; index: number } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 6000); return () => clearTimeout(t); }, [undo]);
  const tick = (t: Todo) => { setUndo({ todo: t, index: todos.filter(x => x.list === t.list).indexOf(t) }); onOp({ op: 'remove', id: t.id }); };
  const full = v.today.length >= TODAY_MAX;

  const drop = (list: TodoList, index?: number) => (e: DragEvent) => {
    e.preventDefault(); setOver(null);
    const id = drag.current; drag.current = null;
    if (!id) return;
    const t = todos.find(x => x.id === id);
    if (!t) return;
    onOp({ op: 'move', id, list, index });
  };
  const zone = (list: TodoList) => ({
    onDragOver: (e: DragEvent) => { if (drag.current && !(list === 'today' && full && todos.find(x => x.id === drag.current)?.list !== 'today')) { e.preventDefault(); setOver(list); } },
    onDragLeave: () => setOver(o => (o === list ? null : o)),
    onDrop: drop(list),
  });

  const item = (t: Todo, i: number, list: TodoList) => (
    <div class={`ti ${list}${editing === t.id ? ' editing' : ''}`} key={t.id} draggable={editing !== t.id}
      onDragStart={e => { drag.current = t.id; e.dataTransfer?.setData('text/plain', t.id); }} onDragEnd={() => { drag.current = null; setOver(null); }}
      onDragOver={e => { if (drag.current && drag.current !== t.id) e.preventDefault(); }} onDrop={e => { e.stopPropagation(); drop(list, i)(e); }}>
      {list === 'today' ? <span class="num">{i + 1}</span> : null}
      <button class="tick" title="Done: removes it (Undo for a few seconds)" onClick={() => tick(t)} />
      <div class="body" onClick={() => setEditing(t.id)}>
        {editing === t.id
          ? <Editor value={t.text} onSave={text => { onOp({ op: 'edit', id: t.id, text }); setEditing(null); }} onCancel={() => setEditing(null)} />
          : <Text text={t.text} />}
        {t.sentTo && <span class="sent">→ sent to {t.sentTo}</span>}
      </div>
      {<span class="acts">
            <button class="send" title="Start a new Claude session with this" onClick={() => onSend(t)}>→ Claude</button>
            {list === 'inbox' && !full && <button title="Move to today's 3" onClick={() => onOp({ op: 'move', id: t.id, list: 'today' })}>↑</button>}
            {list === 'today' && <button title="Back to the inbox" onClick={() => onOp({ op: 'move', id: t.id, list: 'inbox' })}>↓</button>}
            <button title="Delete" onClick={() => tick(t)}>✕</button>
          </span>}
    </div>
  );

  return (
    <>
      <div class="todo-bg" onClick={onClose} />
      <aside class="todo" aria-label="To do">
        <div class="hd"><span class="lbl hi">To do</span><span class="lbl">{v.open} open</span><span class="sp" /><span class="lbl">⌃T adds from anywhere</span><button class="x" title="Close (T or Esc)" onClick={onClose}>✕</button></div>
        <div class="scroll">
          <section class={`today${over === 'today' ? ' over' : ''}`} {...zone('today')}>
            <span class="lbl o">Today's {TODAY_MAX}</span>
            {v.today.map((t, i) => item(t, i, 'today'))}
            {Array.from({ length: TODAY_MAX - v.today.length }, (_, i) => <div class="slot" key={`s${i}`}><span class="num">{v.today.length + i + 1}</span>drag something here, or press ↑ on an inbox item</div>)}
          </section>
          <section class={`inbox${over === 'inbox' ? ' over' : ''}`} {...zone('inbox')}>
            <span class="lbl">Inbox · {v.inbox.length}</span>
            <div class="add"><span class="plus">+</span><Editor value="" keepOpen placeholder="Add an idea or a to-do…  (Shift+Enter for a new line, “- ” for dot points, #today)" onSave={raw => onOp({ op: 'add', text: raw.replace(/(^|[ \t])#(today|now|inbox|next|idea|later)\b/gi, '$1').trim(), list: /(^|\s)#(today|now)\b/i.test(raw) ? 'today' : 'inbox' })} /></div>
            {v.inbox.map((t, i) => item(t, i, 'inbox'))}
            {v.inbox.length === 0 && <p class="empty">Nothing here. Ideas and next steps go here.</p>}
          </section>
          <section class="notesec">
            <span class="lbl">Notes</span>
            <Notes />
          </section>
        </div>
        {undo && <div class="undo" role="status"><span>Removed “{undo.todo.text.split('\n')[0].slice(0, 40)}”</span><button class="key" onClick={() => { onOp({ op: 'restore', todo: undo.todo, index: undo.index }); setUndo(null); }}>Undo</button></div>}
      </aside>
    </>
  );
}
