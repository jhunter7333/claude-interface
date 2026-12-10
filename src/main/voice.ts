import { displayName } from '../shared/names';
// Darrow's voice (spec 7.4): ElevenLabs with the voice he already has, the Mac's own voice if that fails, nothing
// while muted (~/.claude/orb.muted, shared with the orb). One line at a time, so he never talks over himself.
import { join } from 'node:path';
import type { Session } from '../shared/types';
import type { Keys } from './brain';

const VOICE_ID = '8HgDouPz4yI9mKigQKEG';
const MODEL_ID = 'eleven_flash_v2_5';

export interface VoiceDeps {
  keys: () => Keys;
  fetch: typeof fetch;
  play: (file: string) => Promise<void>;
  say: (text: string) => Promise<void>;
  write: (file: string, data: Buffer) => void;
  muted: () => boolean;
  tmp: string;
}

/** Told when the voice really starts (with about how long it lasts) and when it has finished, so the words on screen
 *  and the orb move with him (owner 7 Dec: they ran ahead and stopped before he did). */
export interface Timing { start?: (ms: number) => void; end?: () => void }

export class Voice {
  private chain: Promise<void> = Promise.resolve();
  private n = 0;
  constructor(private d: VoiceDeps) {}

  speak(text: string, timing: Timing = {}): Promise<void> {
    const t = text.trim();
    this.chain = this.chain.then(() => (t && !this.d.muted() ? this.one(t, timing) : undefined)).catch(() => {});
    return this.chain;
  }

  private async one(text: string, timing: Timing): Promise<void> {
    try { await this.voice(text, timing); } finally { timing.end?.(); }
  }

  private async voice(text: string, timing: Timing): Promise<void> {
    const key = this.d.keys().elevenlabs;
    if (key) {
      try {
        const r = await this.d.fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_128`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'xi-api-key': key },
          body: JSON.stringify({ text, model_id: MODEL_ID, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
          signal: AbortSignal.timeout(20_000),
        });
        if (r.ok) {
          const file = join(this.d.tmp, `darrow-${process.pid}-${++this.n % 4}.mp3`);
          const audio = Buffer.from(await r.arrayBuffer());
          this.d.write(file, audio);
          timing.start?.(Math.round(audio.length / 16)); // 128 kbit/s: 16 bytes a millisecond
          await this.d.play(file);
          return;
        }
      } catch { /* fall through to the Mac voice */ }
    }
    timing.start?.(text.split(/\s+/).filter(Boolean).length * 400); // the Mac voice: about 400 ms a word
    await this.d.say(text);
  }
}

const who = (s: Session) => displayName(s);
const lower = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const cap = (t: string, n: number) => { const w = t.trim().split(/\s+/); return w.length > n ? `${w.slice(0, n).join(' ')}…` : t.trim(); };
/** What it needs you for, in one short sentence (owner 8 Dec: "X needs you." said nothing about what). */
export function needsWhat(s: Session): string {
  const q = s.choice?.questions[0]?.question;
  if (q) return `It asks: ${lower(cap(q, 18))}`;
  const perm = s.askKind === 'prompt' ? s.status.match(/permission to (.+?)\.?$/i)?.[1] : null;
  if (perm) return `It wants permission to ${cap(perm, 10)}.`;
  const ask = s.summary?.needs || s.questions[0]?.text;
  if (ask) { const t = lower(cap(ask, 18)); return `It asks: ${/[.?!…]$/.test(t) ? t : `${t}?`}`; }
  return '';
}
const done = (s: Session) => s.state === 'ready' || !!s.summary?.finished;

/** What Darrow says about the change between two snapshots: template sentences, empty when nothing needs saying. */
export function alertsFor(before: Session[], after: Session[]): string {
  const was = new Map(before.map(s => [s.id, s]));
  const out: string[] = [];
  for (const s of after) {
    const p = was.get(s.id);
    if (!p || s.closedAt || s.ended) continue;
    if (s.state === 'ask' && p.state !== 'ask') out.push([`${who(s)} needs you.`, needsWhat(s)].filter(Boolean).join(' '));
    else if (s.state === 'stall' && p.state !== 'stall') out.push(`${who(s)} has gone quiet.`);
  }
  const groups = new Set(after.filter(s => s.group).map(s => s.group!));
  for (const g of groups) {
    const now = after.filter(s => s.group === g && !s.closedAt), then = before.filter(s => s.group === g);
    if (now.length && now.every(done) && !(then.length && then.every(done))) out.push(`Team ${g} has finished.`);
  }
  return out.join(' ');
}
