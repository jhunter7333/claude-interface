import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface TmuxSession { name: string; pid: number; cwd: string; dead: boolean }

/** Typed key by key, or pasted as one block: long or multi-line text, and any message with files, whose paths Claude Code
 *  only takes as attachments from a paste (owner 9 Dec: a dropped screenshot was typed and arrived as plain text). */
export const asPaste = (text: string, force: boolean) => force || text.includes('\n') || text.length > 400;

/** All tmux access goes through here, on a private server (`tmux -L dash`). */
export class Tmux {
  constructor(readonly server = 'dash') {}

  private async tmux(args: string[]): Promise<string> {
    const { stdout } = await run('tmux', ['-L', this.server, ...args], { maxBuffer: 16 * 1024 * 1024 });
    return stdout;
  }

  async newSession(name: string, cwd: string, command: string[]): Promise<void> {
    await this.tmux(['new-session', '-d', '-s', name, '-c', cwd, '-x', '200', '-y', '50', '--', ...command]);
    for (const [k, v] of [['remain-on-exit', 'off'], ['status', 'off'], ['history-limit', '50000']]) {
      await this.tmux(['set-option', '-t', `=${name}:`, k, v]);
    }
    await this.tmux(['set-option', '-g', 'focus-events', 'on']); // Claude Code asks for focus tracking
    await this.tmux(['set-option', '-g', 'mouse', 'on']); // wheel scrolls tmux history (alt screen has no xterm scrollback)
  }

  async list(): Promise<TmuxSession[]> {
    let out: string;
    // '|' not tab: without a UTF-8 locale (apps opened from Finder) tmux prints tabs as '_'. Folder goes last as it may contain '|'.
    try { out = await this.tmux(['list-sessions', '-F', '#{session_name}|#{pane_pid}|#{pane_dead}|#{pane_current_path}']); }
    catch { return []; } // no server running
    return Tmux.parseList(out);
  }

  static parseList(out: string): TmuxSession[] {
    return out.split('\n').filter(Boolean).map(l => {
      const [name, pid, dead, ...rest] = l.split('|');
      return { name, pid: Number(pid), dead: dead === '1', cwd: rest.join('|') };
    });
  }

  async sendText(name: string, text: string, enter = true, paste = false): Promise<void> {
    // '=' = exact name (tmux otherwise matches a prefix: 'plain' would hit 'plain-2'); '--' lets text start with '-'.
    if (!asPaste(text, paste)) await this.tmux(['send-keys', '-t', `=${name}:`, '-l', '--', text]);
    else {
      // Typed key by key, every newline was an Enter: a long message went in pieces and the rest sat unsent in the
      // input box (owner 7 Dec). Paste it as one block instead (-p: bracketed, as a terminal paste is), then give
      // Claude Code a moment to take it in before Enter.
      const buf = `dash-send-${process.pid}-${Date.now()}`;
      await this.feed(['load-buffer', '-b', buf, '-'], text);
      await this.tmux(['paste-buffer', '-p', '-d', '-b', buf, '-t', `=${name}:`]);
      await new Promise(r => setTimeout(r, Math.min(1500, 250 + text.length / 20)));
    }
    if (enter) await this.tmux(['send-keys', '-t', `=${name}:`, 'Enter']);
  }

  /** Runs tmux with `input` on its stdin. */
  private feed(args: string[], input: string): Promise<void> {
    return new Promise((ok, fail) => {
      const p = spawn('tmux', ['-L', this.server, ...args], { stdio: ['pipe', 'ignore', 'pipe'] });
      let err = '';
      p.stderr.on('data', d => { err += d; });
      p.on('error', fail);
      p.on('close', code => (code === 0 ? ok() : fail(new Error(err.trim() || `tmux ${args[0]} exited ${code}`))));
      p.stdin.end(input);
    });
  }

  async kill(name: string): Promise<void> {
    await this.tmux(['kill-session', '-t', `=${name}`]);
  }

  attachArgs(name: string): string[] {
    return ['-L', this.server, 'attach-session', '-t', `=${name}`];
  }

  /** One named key (a digit, Tab, Enter…), as a keypress rather than text. */
  async keys(name: string, key: string): Promise<void> {
    await this.tmux(['send-keys', '-t', `=${name}:`, key]);
  }

  async capture(name: string, lines = 200): Promise<string> {
    return this.tmux(['capture-pane', '-p', '-J', '-t', `=${name}:`, '-S', `-${lines}`]);
  }

  /** Lowercase, [a-z0-9-] only, max 40 chars; -2, -3… when the name is taken. */
  static safeName(label: string, taken: string[]): string {
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'session';
    if (!taken.includes(base)) return base;
    for (let i = 2; ; i++) {
      const name = `${base.slice(0, 40 - String(i).length - 1)}-${i}`;
      if (!taken.includes(name)) return name;
    }
  }
}
