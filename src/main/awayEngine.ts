// Away mode in the main process (spec section 2): keeps running while the window is hidden overnight, sends only the
// rules' fixed words through Actions, logs every send, and keeps the Mac awake until the owner is back.
import type { Action, ActionResult, AwayReport, AwayState, BoardSnapshot, Session } from '../shared/types';
import { decideAway, startMarks } from './away';
import { buildReport } from './report';
import type { Store } from './store';

export interface AwayDeps {
  store: Store;
  act: (a: Action) => Promise<ActionResult>;
  snapshot: () => BoardSnapshot;
  now?: () => number;
  keepAwake: { start(): void; stop(): void };
  /** Claude Code's usage limit has reset since a session stopped on it. */
  limitReset: () => boolean;
  onChange?: (s: AwayState | null) => void;
  /** I'm back: every card counts as looked at, so the strips start fresh after the report. */
  onBack?: () => void;
  /** A permission or choice prompt is on the session's screen now (or the screen cannot be read). With nobody there,
   *  the screen is read before every send, not only the board's flag (review 8 Dec). */
  promptOnScreen?: (id: string) => Promise<boolean>;
}

export class AwayEngine {
  private prev: Session[] | null = null;
  private busy = false;
  constructor(private readonly d: AwayDeps) {}
  private now() { return (this.d.now ?? Date.now)(); }
  private save(s: AwayState | null) { this.d.store.update(x => { x.away = s; }); this.d.onChange?.(s); }

  state(): AwayState | null { return this.d.store.get().away ?? null; }

  start(kind: 'out' | 'sleep'): AwayState {
    const snap = this.d.snapshot();
    const s: AwayState = { kind, since: this.now(), sent: [], start: startMarks(snap.sessions), week: snap.limits.sevenDay, woke: {} };
    this.prev = snap.sessions;
    this.save(s);
    this.d.keepAwake.start();
    return s;
  }

  back(): AwayReport {
    const st = this.state();
    const snap = this.d.snapshot();
    const r = buildReport(st ?? { kind: 'out', since: this.now(), sent: [], start: {}, week: null, woke: {} }, snap.sessions, this.now(), snap.limits.sevenDay);
    this.d.keepAwake.stop();
    this.save(null);
    this.d.onBack?.();
    return r;
  }

  resume(): void { if (this.state()) this.d.keepAwake.start(); }

  async onSnapshot(snap: BoardSnapshot): Promise<void> {
    const st = this.state();
    const prev = this.prev ?? snap.sessions;
    this.prev = snap.sessions;
    if (!st || this.busy) return;
    this.busy = true;
    let sent = false;
    try {
      for (const m of decideAway(prev, snap.sessions, st, this.now(), this.d.limitReset())) {
        if (await this.d.promptOnScreen?.(m.id).catch(() => true)) continue;
        const r = await this.d.act({ type: 'answer', id: m.id, text: m.words }).catch(() => ({ ok: false as const, reason: 'error' }));
        if (!r.ok) continue;
        sent = true;
        const s = snap.sessions.find(x => x.id === m.id)!;
        st.sent.push({ at: this.now(), id: m.id, name: s.peerName || s.name || m.id.slice(0, 8), words: m.words, rule: m.rule });
        if (m.rule === 'wake' && s.waitsOn) st.woke[m.id] = [...(st.woke[m.id] ?? []), s.waitsOn];
      }
      if (sent && this.state()) this.save(st); // I'm back may have been pressed meanwhile; nothing sent, nothing to write
    } finally { this.busy = false; }
  }
}
