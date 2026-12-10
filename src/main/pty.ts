import { EventEmitter } from 'node:events';
import type { IPty, spawn as Spawn } from 'node-pty';

// tmux sizes the session to its latest client, so a terminal measured while hidden or mid-animation (11x5 seen,
// owner 7 Dec) squeezed Claude Code into a tiny box and made typing crawl. Sizes that small are never real.
const usable = (c: number, r: number) => c >= 40 && r >= 10;

/** One tmux attach client per expanded card. Detaching never touches the tmux session itself. */
export class PtyHub extends EventEmitter {
  private clients = new Map<string, IPty>();
  constructor(private spawn: typeof Spawn, private server = 'dash', private tmuxBin = 'tmux') { super(); }

  /** fresh: a new, empty view is asking. Its old client is replaced, since only a new client gets tmux's full screen
   *  (owner 7 Dec: a view reloaded under a live client showed nothing but the spinner's updates). */
  attach(id: string, tmuxName: string, cols: number, rows: number, fresh = false): void {
    if (this.clients.has(id)) { if (!fresh) return; this.detach(id); }
    const p = this.spawn(this.tmuxBin, ['-L', this.server, 'attach-session', '-t', `=${tmuxName}`], {
      name: 'xterm-256color', ...(usable(cols, rows) ? { cols, rows } : { cols: 120, rows: 40 }), cwd: process.env.HOME,
      env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' } as Record<string, string>,
    });
    this.clients.set(id, p);
    p.onData(d => this.emit('data', id, d));
    p.onExit(() => { if (this.clients.get(id) === p) this.clients.delete(id); this.emit('exit', id); });
  }
  input(id: string, d: string): void { this.clients.get(id)?.write(d); }
  resize(id: string, c: number, r: number): void { if (usable(c, r)) this.clients.get(id)?.resize(c, r); }
  detach(id: string): void { const p = this.clients.get(id); this.clients.delete(id); p?.kill(); }
  detachAll(): void { for (const id of [...this.clients.keys()]) this.detach(id); }
  attached(): string[] { return [...this.clients.keys()]; }
}

export interface PtyHub { on(e: 'data', cb: (id: string, d: string) => void): this; on(e: 'exit', cb: (id: string) => void): this }
