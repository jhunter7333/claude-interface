import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Session } from '../shared/types';

const run = promisify(execFile);
const git = async (cwd: string, ...args: string[]) => (await run('git', args, { cwd, timeout: 5000 })).stdout.trim();
const tryGit = (cwd: string, ...args: string[]) => git(cwd, ...args).catch(() => null);

function shortstat(s: string | null): { added: number; removed: number; files: number } {
  const n = (re: RegExp) => Number(s?.match(re)?.[1] ?? 0);
  return { files: n(/(\d+) files? changed/), added: n(/(\d+) insertions?/), removed: n(/(\d+) deletions?/) };
}

/** Branch, lines changed against the base (upstream, else origin/HEAD) plus uncommitted, and pushed?. */
export async function gitInfo(cwd: string): Promise<{ branch: string | null; diff: Session['diff']; pushed: boolean | null }> {
  const branch = await tryGit(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (branch == null) return { branch: null, diff: null, pushed: null };
  const upstream = await tryGit(cwd, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}');
  const originHead = await tryGit(cwd, 'rev-parse', '--abbrev-ref', 'origin/HEAD');
  // Compare with the default branch when it exists, so a pushed feature branch still shows its changes.
  const base = originHead && originHead !== `origin/${branch}` ? originHead : upstream;
  let diff: Session['diff'] = null;
  if (base) {
    const committed = shortstat(await tryGit(cwd, 'diff', '--shortstat', `${base}...HEAD`));
    const local = shortstat(await tryGit(cwd, 'diff', '--shortstat', 'HEAD'));
    diff = { added: committed.added + local.added, removed: committed.removed + local.removed, files: committed.files + local.files };
  }
  const ahead = upstream ? await tryGit(cwd, 'rev-list', '--count', '@{u}..HEAD') : null;
  return { branch, diff, pushed: upstream ? ahead === '0' : false };
}
