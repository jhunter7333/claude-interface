import { useEffect, useRef, useState } from 'preact/hooks';
import { parseCapture } from '../../shared/todos';
import { dash } from '../store';

/** Quick capture (owner 10 Dec): ⌃T from any app. Enter saves; "→ Claude" (or ⌘Enter, or #claude) starts a new session with it. */
export function Capture() {
  const [text, setText] = useState('');
  const [list, setList] = useState<'today' | 'inbox' | null>(null); // null: follow the #tags
  const [saved, setSaved] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const api = dash()?.todo;
  const parsed = parseCapture(text);
  const where = list ?? parsed.list;

  useEffect(() => api?.onCaptureShow(() => { setText(''); setList(null); setSaved(null); setTimeout(() => box.current?.focus(), 0); }), []);
  useEffect(() => { box.current?.focus(); }, []);

  const close = () => api?.closeCapture();
  const save = async (send: boolean) => {
    if (!parsed.text || !api) return;
    const next = await api.op({ op: 'add', text: parsed.text, list: where });
    const t = next.find(x => x.text === parsed.text && x.list !== 'done');
    if (send || parsed.send) { api.send(parsed.text, t?.id); return; }
    setSaved(where === 'today' && t?.list !== 'today' ? 'Today is full: saved to the inbox' : `Saved to ${where === 'today' ? "today's 3" : 'the inbox'}`);
    setText(''); setList(null);
    setTimeout(close, 650);
  };

  return (
    <div class="cap" onKeyDown={e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Enter') { e.preventDefault(); void save(e.metaKey); }
    }}>
      <div class="in"><span class="plus">+</span>
        <input ref={box} autoFocus placeholder="Add a to-do…   #today  #idea  #claude" value={text} onInput={e => { setText((e.target as HTMLInputElement).value); setSaved(null); }} />
      </div>
      <div class="opts">
        <button class={where === 'today' ? 'on' : ''} onClick={() => setList('today')}>Today</button>
        <button class={where === 'inbox' ? 'on' : ''} onClick={() => setList('inbox')}>Inbox</button>
        <button class={`claude${parsed.send ? ' on' : ''}`} disabled={!parsed.text} onClick={() => void save(true)}>→ New Claude session <kbd>⌘↵</kbd></button>
        <span class="sp" />
        {saved ? <span class="ok">{saved}</span> : <span class="hint"><kbd>↵</kbd> save · <kbd>esc</kbd> close</span>}
      </div>
    </div>
  );
}
