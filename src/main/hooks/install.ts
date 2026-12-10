import { readFile, writeFile, copyFile, mkdir, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SubagentStart', 'SubagentStop', 'SessionEnd'] as const;

const OURS = /^http:\/\/127\.0\.0\.1:\d+\/hook$/;
const isOurs = (h: any) => (typeof h?.url === 'string' && OURS.test(h.url)) || (typeof h?.command === 'string' && /'http:\/\/127\.0\.0\.1:\d+\/hook(\?[^']*)?' \|\| true$/.test(h.command));

/** A command hook that posts the hook's stdin JSON to the board. Silent (nothing reaches Claude's context) and never fails the hook. */
export function hookCommand(port: number, token: string, bind?: string): string {
  const url = `http://127.0.0.1:${port}/hook?k=${token}${bind ? `&dash=${bind}` : ''}`;
  return `curl -s -m 2 -o /dev/null -X POST -H 'content-type: application/json' --data-binary @- '${url}' || true`;
}

/** Decisions inbox (owner 10 Dec): `decide deliver` hands each new answer to the session that asked, on these two events. */
export const DECIDE_EVENTS = ['PostToolUse', 'Stop', 'UserPromptSubmit'] as const;
/** An absolute path to the repo's sh wrapper: it finds node itself and logs a failure to ~/.claude/decisions/deliver.log. */
export const decideHookPath = (home = homedir()) => process.env.DECIDE_HOOK || join(home, 'Code/Claude Interface/bin/decide-hook.sh');
export const decideCommand = (home = homedir()) => `'${decideHookPath(home).replace(/'/g, `'\\''`)}'`;
export const DECIDE_COMMAND = decideCommand();
// The old entry (`decide deliver 2>/dev/null || true`) is still recognised so install replaces it.
const isDecide = (h: any) => typeof h?.command === 'string' && (/\bdecide deliver\b/.test(h.command) || /decide-hook\.sh/.test(h.command));

/** Pure: adds our http hook to every event (and the `decide` wrapper to three), keeping every other hook. Idempotent. */
export function patchSettings(settings: object, port: number, token: string, decideCmd: string = DECIDE_COMMAND): object {
  const s: any = structuredClone(settings);
  s.hooks ??= {};
  for (const ev of HOOK_EVENTS) {
    const kept = (s.hooks[ev] ?? []).filter((m: any) => !(m.hooks ?? []).some(isOurs));
    s.hooks[ev] = [...kept, { hooks: [{ type: 'command', command: hookCommand(port, token), timeout: 3 }] }];
  }
  for (const ev of DECIDE_EVENTS) {
    const kept = (s.hooks[ev] ?? []).filter((m: any) => !(m.hooks ?? []).some(isDecide));
    s.hooks[ev] = [...kept, { hooks: [{ type: 'command', command: decideCmd, timeout: 5 }] }];
  }
  return s;
}

const MARK = '# dash-status';

/** Pure: after `input=$(cat)`, save the status JSON per session for the board. Idempotent. */
export function patchStatusline(script: string, outDir: string): string {
  if (script.includes(MARK)) return script;
  const line = `mkdir -p '${outDir}' 2>/dev/null; sid=$(printf '%s' "$input" | jq -r '.session_id // empty' 2>/dev/null); [ -n "$sid" ] && printf '%s' "$input" > '${outDir}'/"$sid".json 2>/dev/null ${MARK}`;
  const ls = script.split('\n');
  const i = ls.findIndex(l => /^\s*input=\$\(cat\)/.test(l));
  if (i < 0) return script;
  ls.splice(i + 1, 0, line);
  return ls.join('\n');
}

export interface InstallChange { file: string; before: string; after: string }

export async function planInstall(port: number, token: string, home = homedir()): Promise<InstallChange[]> {
  const settingsPath = join(home, '.claude/settings.json');
  const statusPath = join(home, '.claude/statusline.sh');
  const changes: InstallChange[] = [];
  const sBefore = await readFile(settingsPath, 'utf8').catch(() => '{}');
  const sAfter = JSON.stringify(patchSettings(JSON.parse(sBefore), port, token), null, 2) + '\n';
  if (JSON.stringify(JSON.parse(sBefore)) !== JSON.stringify(JSON.parse(sAfter))) changes.push({ file: settingsPath, before: sBefore, after: sAfter });
  const stBefore = await readFile(statusPath, 'utf8').catch(() => '');
  const stAfter = stBefore ? patchStatusline(stBefore, join(home, '.claude/dash/status')) : stBefore;
  if (stAfter !== stBefore) changes.push({ file: statusPath, before: stBefore, after: stAfter });
  return changes;
}

/** Writes each change after backing the file up. Only call after the owner confirmed. */
export async function applyInstall(changes: InstallChange[], now = Date.now()): Promise<void> {
  for (const c of changes) {
    // Owner rule: never write without a backup. Only a missing file (nothing to back up) is allowed through.
    await copyFile(c.file, `${c.file}.dash-backup-${now}`).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; });
    await mkdir(join(c.file, '..'), { recursive: true });
    await writeFile(`${c.file}.dash-tmp`, c.after); // atomic: live sessions read this file
    await rename(`${c.file}.dash-tmp`, c.file);
  }
}
