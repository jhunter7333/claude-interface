import { existsSync } from 'node:fs';

/** New session's project buttons (owner 10 Dec): folders of sessions the app knows, newest first, without repeats,
 *  and only folders that still exist (an old session's deleted folder kept showing as the default). */
export function recentDirs(cwds: (string | null | undefined)[], exists: (p: string) => boolean = existsSync, max = 12): string[] {
  return [...new Set(cwds.filter((c): c is string => !!c))].filter(c => exists(c)).slice(0, max);
}
