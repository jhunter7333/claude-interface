import { useState } from 'preact/hooks';
import type { Action, Choice } from '../../shared/types';
import { Grow } from './Grow';

/** Claude Code's question box, answered on the card (owner 7 Dec): one pick for single choice, ticks for tick-several,
 *  your own words on a single-choice question, then Send answers. The app presses the keys in its terminal and checks
 *  each step; anything unexpected comes back as a plain reason and the owner finishes in the Terminal tab. */
export function ChoiceBox({ id, choice, owned, onAct }: { id: string; choice: Choice; owned: boolean; onAct: (a: Action) => unknown }) {
  const qs = choice.questions;
  const [picks, setPicks] = useState<number[][]>(() => qs.map(() => []));
  const [own, setOwn] = useState<string[]>(() => qs.map(() => ''));
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState('');
  const pick = (i: number, j: number) => {
    setRefused('');
    setPicks(p => p.map((x, k) => (k !== i ? x : qs[i].multi ? (x.includes(j) ? x.filter(y => y !== j) : [...x, j].sort()) : [j])));
    if (!qs[i].multi) setOwn(o => o.map((x, k) => (k === i ? '' : x)));
  };
  const type = (i: number, t: string) => {
    setRefused('');
    setOwn(o => o.map((x, k) => (k === i ? t : x)));
    if (t.trim()) setPicks(p => p.map((x, k) => (k === i ? [] : x)));
  };
  const ready = qs.every((q, i) => picks[i].length > 0 || (!q.multi && own[i].trim()));
  const send = async () => {
    if (!ready || sending) return;
    setSending(true);
    const answers = qs.map((q, i) => (!q.multi && own[i].trim() ? { picks: [], text: own[i].trim() } : { picks: picks[i] }));
    const r = (await Promise.resolve(onAct({ type: 'choose', id, answers })).catch(e => ({ ok: false, reason: (e as Error).message }))) as { ok?: boolean; reason?: string } | undefined;
    setSending(false);
    if (r && r.ok === false) setRefused(r.reason || 'something went wrong');
  };
  return (
    <div class="choice" onClick={e => e.stopPropagation()}>
      {qs.map((q, i) => (
        <div class="cq">
          <div class="cqh"><span class="lbl">{q.header}</span>{q.multi && <span class="hint">tick any</span>}</div>
          <p class="cqq">{q.question}</p>
          <div class={`cqo${q.multi ? ' multi' : ''}`} role={q.multi ? 'group' : 'radiogroup'} aria-label={q.question}>
            {q.options.map((o, j) => {
              const on = picks[i].includes(j);
              return (
                <button class={`opt${on ? ' on' : ''}`} role={q.multi ? 'checkbox' : 'radio'} aria-checked={on ? 'true' : 'false'} disabled={!owned || sending} onClick={() => pick(i, j)}>
                  <span class="box" aria-hidden="true" /><span class="ot"><span class="ol">{o.label}</span>{o.description && o.description !== o.label && <span class="od">{o.description}</span>}</span>
                </button>
              );
            })}
          </div>
          {!q.multi && owned && <Grow class="inp own" placeholder="or type your own answer…" value={own[i]} onValue={t => type(i, t)} max={120} onSend={() => void send()} />}
        </div>
      ))}
      <div class="yrow">
        {owned
          ? <><button class="key go" disabled={!ready || sending} onClick={() => void send()}>{sending ? 'Sending…' : 'Send answers'}</button><span class="hint">or answer in the Terminal tab</span></>
          : <span>Answer it in Ghostty.</span>}
      </div>
      {refused && <div class="refused" role="status">Not sent: {refused}</div>}
    </div>
  );
}
