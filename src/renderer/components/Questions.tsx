import { useState } from 'preact/hooks';
import { Grow } from './Grow';
import type { Question } from '../../shared/types';

/** "1. yes 2. no 3. keep" for several questions; the pick as-is for one. */
export function buildReply(questions: Question[], picks: (string | null)[]): string {
  if (questions.length === 1) return picks[0] ?? '';
  return picks.map((p, i) => (p ? `${i + 1}. ${p.toLowerCase()}` : null)).filter(Boolean).join(' ');
}

/** "What should I test? For example…" → the question in bold, the explanation after it dimmer. */
function Ask({ text }: { text: string }) {
  const i = text.indexOf('?');
  if (i < 0 || i === text.length - 1) return <p><b>{text}</b></p>;
  return <p><b>{text.slice(0, i + 1)}</b> <span class="qx">{text.slice(i + 1).trim()}</span></p>;
}

/** compact (on the board): open questions show a preview and an Answer button that opens the session, where the reply box is (7 Dec). */
export function Questions({ questions, disabled, onSend, compact, onOpen }: { questions: Question[]; disabled?: boolean; onSend: (text: string) => void; compact?: boolean; onOpen?: () => void }) {
  const [picks, setPicks] = useState<(string | null)[]>(() => questions.map(() => null));
  const [free, setFree] = useState('');
  const open = questions.some(q => q.choices.length === 0);
  const reply = open ? free : buildReply(questions, picks);
  const ready = open ? free.trim().length > 0 : picks.every(p => p);
  const answerInFocus = open && compact && !!onOpen;
  return (
    <div onClick={e => e.stopPropagation()}>
      <div class={compact ? 'qa compact' : 'qa'}>
        {questions.map((q, i) => (
          <>
            <span class="n">{questions.length > 1 ? `${i + 1}.` : '→'}</span>
            <div>
              <Ask text={q.text} />
              {q.choices.length > 0 && (
                <div class="ch">
                  {q.choices.map(c => (
                    <button class={picks[i] === c ? 'on' : ''} onClick={() => setPicks(p => p.map((x, j) => (j === i ? (x === c ? null : c) : x)))}><i />{c}</button>
                  ))}
                </div>
              )}
            </div>
          </>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '10px' }}>
        {answerInFocus
          ? <><span class="m dim2" style={{ fontSize: '11px', flex: 1 }}>{questions.length > 1 ? `${questions.length} questions` : 'needs a written answer'}</span>
              <button class="key" onClick={onOpen}>Answer ›</button></>
          : open
          ? <Grow class="inp" placeholder="Reply…" value={free} onValue={setFree} max={160} onSend={() => { if (ready && !disabled) onSend(reply); }} />
          : <span class="m dim2" style={{ fontSize: '11px', flex: 1 }}>{ready ? reply : 'pick an answer for each'}</span>}
        {!answerInFocus && <button class="key" disabled={!ready || disabled} onClick={() => onSend(reply)}><kbd>↵</kbd>Send</button>}
      </div>
    </div>
  );
}
