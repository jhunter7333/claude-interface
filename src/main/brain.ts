import { displayName } from '../shared/names';
// Darrow's model calls (spec 7.4): one call per question or explain, never on a timer. The model is switchable
// (owner 7 Dec): Claude through the subscription for now, DeepSeek once it has credit.
import type { Session } from '../shared/types';

export type Model = 'claude' | 'deepseek';
export interface Keys { deepseek?: string; elevenlabs?: string }
export interface BrainDeps {
  claude: (prompt: string) => Promise<string>;
  fetch: typeof fetch;
  /** Read at call time from ~/.claude/.darrow.env. Never logged, shown or copied. */
  keys: () => Keys;
}
export interface Reply { say: string; draft?: { id: string; name: string; text: string } }

/** Only the two keys Darrow needs, from KEY=value lines (export and quotes allowed). */
export function parseKeys(text: string): Keys {
  const k: Keys = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?(DEEPSEEK_API_KEY|ELEVENLABS_API_KEY)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (m[1] === 'DEEPSEEK_API_KEY') k.deepseek = v; else k.elevenlabs = v;
  }
  return k;
}

export async function think(prompt: string, model: Model, d: BrainDeps): Promise<string> {
  if (model === 'claude') {
    const out = await d.claude(prompt);
    try { const env = JSON.parse(out); if (typeof env?.result === 'string') return env.result.trim(); } catch { /* plain text */ }
    return out.trim();
  }
  const key = d.keys().deepseek;
  if (!key) throw new Error('No DeepSeek key');
  const r = await d.fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: prompt }], max_tokens: 400 }),
    signal: AbortSignal.timeout(30_000),
  });
  if (r.status === 402) throw new Error('DeepSeek has no credit');
  if (r.status === 401) throw new Error('DeepSeek refused the key');
  if (!r.ok) throw new Error(`DeepSeek error ${r.status}`);
  const j = await r.json() as { choices?: { message?: { content?: string } }[] };
  return (j.choices?.[0]?.message?.content ?? '').trim();
}

const name = (s: Session): string => displayName(s);
/** Either name finds the session: its real name, or the short name it uses with other sessions (DOOR2). */
const called = (s: Session, n: string) => [s.name, s.project, s.peerName].some(x => x && x.toLowerCase() === n.toLowerCase());
const stateWord: Record<string, string> = { work: 'working', ask: 'needs the owner', stall: 'stalled', wait: 'waiting', idle: 'stopped', ready: 'ready to close' };

const VOICE = 'You are Darrow, who keeps watch over the owner\'s Claude Code sessions. Plain, short, friendly words; no markdown, no file paths or hashes.';

/** A question about the sessions, with a compact snapshot (each open session in a line or two). */
export function askPrompt(question: string, sessions: Session[]): string {
  const lines = sessions.filter(s => !s.closedAt && !s.ended).map(s => {
    const bits = [`${name(s)}${s.peerName && s.peerName !== name(s) ? ` (also called ${s.peerName})` : ''}: ${stateWord[s.state] ?? s.state}`, s.summary?.now, s.summary?.needs ? `Asks: ${s.summary.needs}` : ''];
    return '- ' + bits.filter(Boolean).join('. ').slice(0, 400);
  });
  return [
    VOICE,
    'Reply with JSON only: {"say": "", "draft": null}. say: your answer, at most 60 words.',
    'draft: only when the owner asks you to tell a session something: {"session": "<its name>", "text": "<the exact message>"}. The owner confirms before it is sent. Else null.',
    '', 'Sessions:', ...(lines.length ? lines : ['(none)']), '', `Owner: ${question}`,
  ].join('\n');
}

/** Explain one session simply, or say what is wrong with a stalled one, from its recent messages. */
export function explainPrompt(s: Session, recent: string[], kind: 'simple' | 'wrong'): string {
  // A proper explanation, said aloud (owner 7 Dec: 50 words was too short to explain anything).
  const ask = kind === 'simple'
    ? 'Explain in 80 to 140 plain spoken words, for someone with no technical background: what this session is for, what it has done so far, where it is up to right now, what comes next, and anything it needs from the owner. Explain any term you use. Speak naturally, in full sentences, no lists.'
    // Clearer (owner 10 Dec): the cause first, then what to do, with the words to send when a message would fix it.
    : 'This session has stopped or gone quiet. In 40 to 90 plain spoken words: in the first sentence, the most likely reason it stopped. Then what it was doing last. Then what the owner should do; if sending it a message would fix it, give the exact words to send, in quotes. Speak naturally, in full sentences, no lists.';
  const m = s.summary;
  const quiet = Math.round((Date.now() - s.lastEventAt) / 60_000);
  return [VOICE, ask, 'Reply with the words only.', '', `Session: ${name(s)} (${stateWord[s.state] ?? s.state})`,
    kind === 'wrong' && s.interrupted ? 'It was stopped by Esc partway through a step; it did not end its turn itself.' : '',
    kind === 'wrong' && s.progress && s.progress.done < s.progress.total ? `Its task list: ${s.progress.done} of ${s.progress.total} done.` : '',
    kind === 'wrong' && quiet > 0 ? `Quiet for ${quiet} min.` : '',
    m?.about ? `What it is for: ${m.about}` : '',
    m?.now || m?.headline ? `Now: ${m.now || m.headline}` : '',
    m?.done?.length ? `Done so far: ${m.done.join('; ')}` : '',
    m?.findings?.length ? `Found: ${m.findings.join('; ')}` : '',
    m?.next ? `Next: ${m.next}` : '',
    m?.forYou?.length ? `Needs from the owner: ${m.forYou.join('; ')}` : m?.needs ? `Needs from the owner: ${m.needs}` : '',
    'Recent messages, oldest first:', ...recent.map(t => `- ${t.slice(0, 1500)}`)].filter(x => x !== '').join('\n');
}

export function parseReply(raw: string, sessions: Session[]): Reply {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return { say: raw.trim() };
  try {
    const o = JSON.parse(m[0]) as { say?: string; draft?: { session?: string; text?: string } | null };
    const say = typeof o.say === 'string' ? o.say.trim() : raw.trim();
    const d = o.draft;
    const target = d?.session && d.text ? sessions.find(s => called(s, d.session!) && !s.closedAt) : undefined;
    return target ? { say, draft: { id: target.id, name: name(target), text: d!.text!.trim() } } : { say };
  } catch { return { say: raw.trim() }; }
}
