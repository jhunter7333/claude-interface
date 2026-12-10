import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Account, DashApi } from '../../shared/types';
import { Terminal } from './Terminal';

const LOGIN = 'dash-login';
type Api = DashApi['account'];
const api = (): Api | undefined => (globalThis as { dash?: DashApi }).dash?.account;

/** Switch account (owner 8 Dec): shows the Claude account in use; a click runs Claude Code's own sign-in in a small
 *  terminal, the browser opens, and the owner picks the other account there. Open and new sessions then use it. */
export function AccountButton({ api: given, pollMs = 1500, terminal }: { api?: Api; pollMs?: number; terminal?: (name: string) => ComponentChildren }) {
  const a = given ?? api();
  const [who, setWho] = useState<Account | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { void a?.status().then(setWho).catch(() => {}); }, []);
  useEffect(() => {
    if (!open || !a) return;
    let stop = false;
    const tick = async () => {
      const r = await a.poll().catch(() => ({ running: true }) as { running: boolean; account?: Account | null });
      if (stop) return;
      if (!r.running) { setOpen(false); if (r.account) setWho(r.account); return; }
      setTimeout(tick, pollMs);
    };
    const t = setTimeout(tick, pollMs);
    return () => { stop = true; clearTimeout(t); };
  }, [open]);
  if (!a) return null;
  const start = async () => { await a.login().catch(() => {}); setOpen(true); };
  const cancel = async () => { setOpen(false); await a.cancel().catch(() => {}); };
  const label = who ? who.email : 'Account';
  return (
    <>
      <button class="key acct" aria-label={`${label} switch`} title={who ? `${who.email}${who.org ? ` · ${who.org}` : ''}${who.plan ? ` · ${who.plan}` : ''}. Click to switch account.` : 'Switch account'}
        onClick={() => void start()}>{who ? <><span class="au">{who.email.split('@')[0]}</span><span class="ad">@{who.email.split('@')[1] ?? ''}</span></> : label}<span class="dim2">switch</span></button>
      {open && (
        <div class="acctpane" role="dialog" aria-label="Switch account">
          <div class="acctpane-in">
            <div class="ah"><span>Switch account</span><button class="key quiet" onClick={() => void cancel()}>Cancel</button></div>
            <p>Your browser opens to sign in. Choose the other account there. Open and new sessions then use it. If it asks for a code, paste it below.</p>
            <div class="aterm">{terminal ? terminal(LOGIN) : <Terminal sessionId={LOGIN} height={240} />}</div>
          </div>
        </div>
      )}
    </>
  );
}
