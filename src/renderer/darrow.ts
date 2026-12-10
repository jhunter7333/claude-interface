// Darrow's state in the renderer, shared by his column and his screen: what he last said, the model switch, mute, and a
// drafted message waiting for the owner's OK (nothing is sent without it).
import { useEffect, useState } from 'preact/hooks';
import type { DarrowReply } from '../shared/types';

export interface DarrowState {
  model: 'claude' | 'deepseek'; muted: boolean; hasDeepseek: boolean;
  said: string; saidAt: number; busy: boolean; error: string; draft: DarrowReply['draft'] | null;
  /** How long his words take to come in; true while his voice is playing. */
  sayMs: number; talking: boolean;
}
const BLANK: DarrowState = { model: 'claude', muted: false, hasDeepseek: false, said: '', saidAt: 0, busy: false, error: '', draft: null, sayMs: 0, talking: false };
let st: DarrowState = BLANK;
const subs = new Set<(s: DarrowState) => void>();
const set = (p: Partial<DarrowState>) => { st = { ...st, ...p }; subs.forEach(f => f(st)); };
const api = () => (globalThis as { dash?: import('../shared/types').DashApi }).dash?.darrow;

let started = false;
function start() {
  if (started) return;
  started = true;
  const a = api();
  if (!a) return;
  void a.get().then(g => set(g)).catch(() => {});
  // Sent when his voice really starts (ms = how long it lasts), or at once with ms 0 when nothing is spoken.
  a.onSay(({ text, ms }) => set({ said: text, saidAt: Date.now(), sayMs: ms || speakMs(text), talking: ms > 0 }));
  a.onHush?.(() => set({ talking: false }));
}

/** About speaking pace: each word comes in this long after the one before. */
export const WORD_MS = 165;
/** How long his words take to come in (and roughly to say). */
export const speakMs = (t: string) => t.split(/\s+/).filter(Boolean).length * WORD_MS + 300;
export type Mood = 'idle' | 'thinking' | 'speaking';
/** The orb's state (owner 7 Dec: it never reacted): thinking while he works on an answer, speaking while his words come in. */
export function moodOf(s: Pick<DarrowState, 'busy' | 'talking' | 'saidAt' | 'sayMs'>, now: number): Mood {
  if (s.busy) return 'thinking';
  if (s.talking) return 'speaking';
  return s.saidAt && now - s.saidAt < s.sayMs ? 'speaking' : 'idle';
}
/** The mood, kept current: it re-renders when the speaking time runs out. */
export function useMood(): Mood {
  const s = useDarrow();
  const [, tick] = useState(0);
  const m = moodOf(s, Date.now());
  useEffect(() => {
    if (m !== 'speaking' || s.talking) return; // while he talks, the end of his voice re-renders
    const t = setTimeout(() => tick(x => x + 1), s.saidAt + s.sayMs - Date.now() + 20);
    return () => clearTimeout(t);
  }, [m, s.saidAt, s.talking]);
  return m;
}

export function useDarrow(): DarrowState {
  const [s, setS] = useState(st);
  useEffect(() => { start(); subs.add(setS); setS(st); return () => { subs.delete(setS); }; }, []);
  return s;
}

export async function askDarrow(q: string, speak: boolean): Promise<void> {
  const a = api();
  if (!a || !q.trim()) return;
  set({ busy: true, error: '', draft: null });
  try {
    const r = await a.ask(q.trim(), speak);
    // His words arrive by onSay (when the voice starts, if he speaks); this only ends the thinking and keeps any draft.
    set(r.error ? { busy: false, error: r.error } : { busy: false, draft: r.draft ?? null, ...(st.said === r.say ? {} : { said: r.say, saidAt: Date.now(), sayMs: speakMs(r.say), talking: false }) });
  } catch (e) { set({ busy: false, error: (e as Error).message }); }
}
export async function explainSession(id: string, kind: 'simple' | 'wrong'): Promise<DarrowReply> {
  const a = api();
  if (!a) return { say: '', error: 'not available' };
  set({ busy: true, error: '' });
  const r = await a.explain(id, kind).catch(e => ({ say: '', error: (e as Error).message }));
  set({ busy: false, ...(r.error ? { error: r.error } : {}) });
  return r;
}
export const setModel = (m: DarrowState['model']) => { set({ model: m, error: '' }); void api()?.setModel(m); };
export const setMuted = (on: boolean) => { set({ muted: on }); void api()?.setMuted(on); };
export const dropDraft = () => set({ draft: null });
/** For tests. */
export const _reset = (p: Partial<DarrowState> = {}) => { st = { ...BLANK, ...p }; started = false; subs.forEach(f => f(st)); };
