import { useState } from 'preact/hooks';
import type { Action } from '../../shared/types';
import { askDarrow, dropDraft, setModel, setMuted, useDarrow } from '../darrow';
import { Grow } from './Grow';

/** Ask Darrow: the question box, the model switch (owner 7 Dec), mute, and any message he drafted, sent only on Send. */
export function DarrowAsk({ onAct, speak }: { onAct: (a: Action) => unknown; speak: boolean }) {
  const d = useDarrow();
  const [q, setQ] = useState('');
  const ask = () => { if (!q.trim() || d.busy) return; void askDarrow(q, speak); setQ(''); };
  return (
    <div class="dask">
      <div class="askd">
        <Grow class="dq" placeholder={d.busy ? 'Darrow is thinking…' : 'Ask Darrow anything…'} value={q} onValue={setQ} onSend={ask} max={120} />
      </div>
      <div class="dctl">
        <span class="seg" role="group" aria-label="Darrow's model">
          <button class={d.model === 'claude' ? 'on' : ''} onClick={() => setModel('claude')}>Claude</button>
          <button class={d.model === 'deepseek' ? 'on' : ''} onClick={() => setModel('deepseek')} title={d.hasDeepseek ? '' : 'No DeepSeek key found'}>DeepSeek</button>
        </span>
        <button class="mute" onClick={() => setMuted(!d.muted)}>{d.muted ? 'Unmute' : 'Mute'}</button>
      </div>
      {d.error && <div class="refused" role="status">{d.error}</div>}
      {d.draft && (
        <div class="draft">
          <div class="lbl">Send to {d.draft.name}:</div>
          <div class="tx">{d.draft.text}</div>
          <div class="row">
            <button class="key darrow" onClick={() => { onAct({ type: 'answer', id: d.draft!.id, text: d.draft!.text }); dropDraft(); }}>Send</button>
            <button class="key" onClick={dropDraft}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
