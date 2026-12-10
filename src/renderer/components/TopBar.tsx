import { useEffect, useState } from 'preact/hooks';
import type { Action, AlertLevel, BoardSnapshot } from '../../shared/types';
import { dash } from '../store';
import { Confirm } from './Confirm';

const LEVELS: [AlertLevel, string, string][] = [['off', 'Off', 'No notifications'], ['needs', 'Needs you', 'A notification when a session needs you'], ['all', 'Everything', 'Also when a session finishes']];
/** Mac and phone notifications (owner 10 Dec): off, needs you only, or everything. */
export function AlertsSwitch() {
  const [level, setLevel] = useState<AlertLevel | null>(null);
  useEffect(() => { void dash()?.alerts?.get().then(setLevel); }, []);
  const [pair, setPair] = useState<{ code: string; phones: { id: string; name: string; at: number; push: boolean }[] } | null>(null);
  // While the code is showing, the list refreshes so a phone appears as it pairs and turns alerts on.
  useEffect(() => {
    if (!pair) return;
    const t = setInterval(() => void dash()?.phone?.list().then(phones => setPair(p => (p ? { ...p, phones } : p))), 3000);
    return () => clearInterval(t);
  }, [!!pair]);
  if (!level) return null;
  const pick = (l: AlertLevel) => { setLevel(l); void dash()?.alerts?.set(l); };
  const phone = dash()?.phone;
  const addPhone = async () => { if (phone) setPair({ code: await phone.code(), phones: await phone.list() }); };
  const remove = async (id: string) => { await phone?.remove(id); const phones = (await phone?.list()) ?? []; setPair(p => (p ? { ...p, phones } : p)); };
  return (
    <span class="alerts"><span class="dim2">Alerts</span>
      <span class="seg" role="group" aria-label="Alerts">{LEVELS.map(([l, label, tip]) => <button class={l === level ? 'on' : ''} title={tip} onClick={() => pick(l)}>{label}</button>)}</span>
      {phone && <button class="key" title="Alerts and a widget on your phone" onClick={() => void addPhone()}>Add phone</button>}
      {pair && (
        <Confirm title="Add a phone" okLabel="Done" onOk={() => setPair(null)} onCancel={() => setPair(null)}>
          <p class="dim2">On the phone, open Sessions from the Home Screen, or run the widget script, and type this code. It works once, for 10 minutes.</p>
          <div class="paircode">{pair.code.slice(0, 3)} {pair.code.slice(3)}</div>
          <button class="key" onClick={() => void dash()?.alerts?.test?.()}>Send test alert</button>
          {pair.phones.length > 0 && <ul class="phones">{pair.phones.map(d => (
            <li key={d.id}><span>{d.name}</span><span class="dim2">{d.push ? 'alerts on' : 'paired'}</span><button class="key" onClick={() => void remove(d.id)}>Remove</button></li>
          ))}</ul>}
        </Confirm>
      )}
    </span>
  );
}
import { ClosedToday } from './ClosedToday';
import { UsageRing } from './UsageRing';
import { AccountButton } from './AccountButton';

export function TopBar({ snapshot, onNew, onJump, onAct = () => {}, onAll, onSupport, onTodo, todoCount = 0, onDecisions }: { snapshot: BoardSnapshot; onNew: () => void; /** To do (owner 10 Dec) */ onTodo?: () => void; todoCount?: number; /** Decisions inbox (owner 10 Dec) */ onDecisions?: () => void; onJump: () => void; onAct?: (a: Action) => unknown; onAll?: () => void; onSupport?: () => void }) {
  const open = snapshot.sessions.filter(s => !s.closedAt && !s.ended).length; // the same sessions the board shows (7 Dec)
  const { fiveHour, sevenDay } = snapshot.limits;
  const parts = [`${open} sessions`];
  return (
    <div class="topbar">
      <button class="key darrow" onClick={onNew}><kbd>N</kbd>+ New session</button>
      <button class="key" onClick={onJump}><kbd>⌘K</kbd>Jump to…</button>
      {onAll && <button class="key" onClick={onAll}><kbd>G</kbd>All terminals</button>}
      {onTodo && <button class="key todobtn" title="Today's 3, ideas and next steps. ⌃T adds one from any app." onClick={onTodo}><kbd>T</kbd>To do{todoCount > 0 && <span class="n">{todoCount}</span>}</button>}
      {onDecisions && (snapshot.decisions?.counts.open ?? 0) > 0 && (
        <button class={`key decbtn${snapshot.decisions!.counts.stale > 0 ? ' stale' : ''}`} title="Questions sessions filed instead of stopping. Over a day old turns orange." onClick={onDecisions}><kbd>D</kbd>Decisions <span class="n">{snapshot.decisions!.counts.open}</span></button>
      )}
      <ClosedToday sessions={snapshot.sessions} now={Date.now()} onAct={onAct} />
      <span class="sp" />
      <span class="m dim2" style={{ fontSize: '11px' }}>{parts.join(' · ')}</span>
      {onSupport && <button class="key" title="Open a session that knows this dashboard: ask it to fix something or add a feature" onClick={onSupport}>Support</button>}
      <AlertsSwitch />
      <AccountButton />
      <UsageRing week={sevenDay} fiveHour={fiveHour} forecast={snapshot.forecast} />
    </div>
  );
}
