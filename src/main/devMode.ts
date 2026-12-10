// The dev copy (owner 10 Dec): `DASH_DEV=1` makes the app fully separate from the live one, which is the queue keeper
// every session depends on. Every decision about that lives here so it is tested in one place. Pure.
import { join } from 'node:path';

export interface DevPlan {
  dev: boolean;
  /** Folder for saved data. */ userData: (live: string) => string;
  tmuxServer: string;
  /** 0 = any free port. */ hookPort: number | undefined;
  /** Claude Code hooks and settings are never touched. */ installHooks: boolean;
  /** dash-queues.json and dash-queue-access.json are never written. */ writeQueueFiles: boolean;
  /** ~/.claude/dash-sessions.json (names for `decide`) is never written. */ writeSessionNames: boolean;
  heavyLock: (home: string) => string;
  /** The decisions pile: the dev copy has its own, never ~/.claude/decisions. */ decisionsDir: (home: string) => string;
  phonePort: number;
  /** No push to phones. */ pushPhones: boolean;
  notifyTitle: (t: string) => string;
  windowTitle: string;
  /** One window only per userData folder, so the dev copy runs alongside the live one. */ singleInstance: true;
}

export const isDev = (env: Record<string, string | undefined>) => env.DASH_DEV === '1';

export function devPlan(env: Record<string, string | undefined>): DevPlan {
  const dev = isDev(env);
  return {
    dev,
    userData: live => (dev ? `${live}-dev` : live),
    tmuxServer: dev ? 'dash-dev' : 'dash',
    hookPort: dev ? 0 : undefined,
    installHooks: !dev,
    writeQueueFiles: !dev,
    writeSessionNames: !dev,
    decisionsDir: home => join(home, dev ? '.claude/decisions-dev' : '.claude/decisions'),
    heavyLock: home => join(home, dev ? '.dash-dev' : '.dash', 'heavy.lock'),
    phonePort: Number(env.DASH_PHONE_PORT) || (dev ? 47832 : 47822),
    pushPhones: !dev,
    notifyTitle: t => (dev ? `DEV · ${t}` : t),
    windowTitle: dev ? 'Claude Interface (dev)' : 'Claude Interface',
    singleInstance: true,
  };
}
