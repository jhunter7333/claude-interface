import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';

/** Login-shell PATH first, then what we have, without repeats; common install folders if the shell gave nothing. */
export function mergePath(current: string, login: string | null, home = homedir()): string {
  const fallback = ['/opt/homebrew/bin', '/usr/local/bin', `${home}/.local/bin`, `${home}/.claude/local`, `${home}/.npm-global/bin`];
  const parts = [...(login ? login.split(':') : fallback), ...current.split(':')].filter(Boolean);
  return [...new Set(parts)].join(':');
}

/** Apps opened from Finder get a bare PATH; ask the login shell for the real one so tmux, claude and git are found. */
export function fixPath(): void {
  let login: string | null = null;
  try {
    const shell = process.env.SHELL || '/bin/zsh';
    const out = execFileSync(shell, ['-ilc', 'printf "__P__%s__P__" "$PATH"'], { timeout: 4000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    login = out.match(/__P__(.*)__P__/)?.[1] ?? null;
  } catch { /* fall back */ }
  process.env.PATH = mergePath(process.env.PATH ?? '/usr/bin:/bin', login);
  process.env.LANG = mergeLang(process.env);
}

/** Finder apps have no LANG; tmux and Claude Code need UTF-8. */
export const mergeLang = (env: Record<string, string | undefined>) => env.LANG || 'en_US.UTF-8';

/** The dev server address, only for an unpackaged run (7 Dec: the built app, started from a shell that had run
 *  `npm run dev`, inherited ELECTRON_RENDERER_URL and loaded a dead localhost page: a black screen). */
export const devRendererUrl = (packaged: boolean, env: Record<string, string | undefined>) => (!packaged && env.ELECTRON_RENDERER_URL) || null;
