import { execFile } from 'node:child_process';
import { homedir } from 'node:os';

/** Switch account (owner 8 Dec): two Claude accounts on this Mac, and when one runs out the owner signs in to the other,
 *  which every open and new session then uses. The app runs Claude Code's own sign-in (`claude auth login`) in a
 *  terminal and the browser does the rest: it never reads, stores or passes a password or token. */
export interface Account { email: string; org: string; plan: string }
export const LOGIN_NAME = 'dash-login';

/** Only the email, organisation and plan leave `claude auth status`. */
export function accountOf(json: string): Account | null {
  try {
    const o = JSON.parse(json);
    if (!o?.loggedIn || typeof o.email !== 'string') return null;
    return { email: o.email, org: typeof o.orgName === 'string' ? o.orgName : '', plan: typeof o.subscriptionType === 'string' ? o.subscriptionType : '' };
  } catch { return null; }
}

const claude = (args: string[]) => new Promise<string>((res, rej) =>
  execFile('claude', args, { timeout: 15_000, encoding: 'utf8' }, (err, out) => (err && !out ? rej(err) : res(out))));

export function setupAccount(d: {
  ipc: { handle(channel: string, f: (...a: any[]) => unknown): void };
  tmux: { newSession(name: string, cwd: string, cmd: string[]): Promise<void>; kill(name: string): Promise<void>; list(): Promise<{ name: string; dead?: boolean }[]> };
  /** Terminals allowed to attach: the sign-in's is added while it runs. */ allow: Set<string>;
  run?: (args: string[]) => Promise<string>; home?: string;
}): void {
  const run = d.run ?? claude;
  const status = async () => accountOf(await run(['auth', 'status', '--json']).catch(() => ''));
  d.ipc.handle('account:status', status);
  d.ipc.handle('account:login', async () => {
    await d.tmux.kill(LOGIN_NAME).catch(() => undefined);
    await d.tmux.newSession(LOGIN_NAME, d.home ?? homedir(), ['claude', 'auth', 'login', '--claudeai']);
    d.allow.add(LOGIN_NAME);
  });
  d.ipc.handle('account:poll', async () => {
    const t = (await d.tmux.list().catch(() => [])).find(x => x.name === LOGIN_NAME);
    if (t && !t.dead) return { running: true };
    if (t?.dead) await d.tmux.kill(LOGIN_NAME).catch(() => undefined);
    d.allow.delete(LOGIN_NAME);
    return { running: false, account: await status() };
  });
  d.ipc.handle('account:cancel', async () => { d.allow.delete(LOGIN_NAME); await d.tmux.kill(LOGIN_NAME).catch(() => undefined); });
}
