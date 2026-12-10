import { test, expect, vi } from 'vitest';
import { accountOf, setupAccount, LOGIN_NAME } from '../../src/main/account';

test('only the email, organisation and plan leave auth status (owner 8 Dec)', () => {
  const json = JSON.stringify({ loggedIn: true, email: 'a@b.co', orgName: "A's Org", subscriptionType: 'max', orgId: 'x', storedLoginOrganizationUuid: 'y', configDirectory: '/z' });
  expect(accountOf(json)).toEqual({ email: 'a@b.co', org: "A's Org", plan: 'max' });
  expect(accountOf(JSON.stringify({ loggedIn: false }))).toBeNull();
  expect(accountOf('not json')).toBeNull();
});

test('Switch account runs Claude Code\'s own sign-in in its own terminal, never touching a token (owner 8 Dec)', async () => {
  const handlers = new Map<string, (...a: any[]) => any>();
  const live = new Set<string>(['dash-login']);
  const tmux = {
    newSession: vi.fn(async (name: string) => { live.add(name); }),
    kill: vi.fn(async (name: string) => { live.delete(name); }),
    list: vi.fn(async () => [...live].map(name => ({ name, dead: false }))),
  };
  const run = vi.fn(async () => JSON.stringify({ loggedIn: true, email: 'two@b.co', orgName: 'Two', subscriptionType: 'max' }));
  const allow = new Set<string>();
  setupAccount({ ipc: { handle: (c: string, f: any) => handles(c, f) }, tmux, run, allow, home: '/h' });
  function handles(c: string, f: any) { handlers.set(c, f); }
  expect(await handlers.get('account:status')!()).toEqual({ email: 'two@b.co', org: 'Two', plan: 'max' });
  expect(run).toHaveBeenCalledWith(['auth', 'status', '--json']);
  await handlers.get('account:login')!();
  expect(tmux.kill).toHaveBeenCalledWith(LOGIN_NAME); // a stale sign-in is replaced
  expect(tmux.newSession).toHaveBeenCalledWith(LOGIN_NAME, '/h', ['claude', 'auth', 'login', '--claudeai']);
  expect(allow.has(LOGIN_NAME)).toBe(true); // its terminal may attach
  expect(await handlers.get('account:poll')!()).toMatchObject({ running: true });
  live.delete(LOGIN_NAME); // sign-in finished: the command exits and its session ends
  expect(await handlers.get('account:poll')!()).toEqual({ running: false, account: { email: 'two@b.co', org: 'Two', plan: 'max' } });
  expect(allow.has(LOGIN_NAME)).toBe(false);
});
