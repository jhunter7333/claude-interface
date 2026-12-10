import type { Pending, Session } from '../../shared/types';

/** The test run a session has going in the background, if any (owner 7 Dec: testing mode). */
export const testJob = (s: Session): Pending | undefined => s.pending.find(p => p.kind === 'job' && p.test);

const ago = (ms: number) => { const m = Math.floor(ms / 60_000); return m < 1 ? `${Math.max(1, Math.round(ms / 1000))}s` : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };

/** Live tests or CI: what is running, how far through, failures, and for how long. */
export function TestBar({ s, now }: { s: Session; now: number }) {
  const p = testJob(s);
  if (!p) return null;
  // The log's own counter first; else the model's count of the main unit (owner 9 Dec: 3 of 6 signups).
  const c = p.status?.count;
  const pr = p.progress?.total ? p.progress : c ? { ...p.progress, done: c.done, total: c.total, unit: c.unit } : (p.progress ?? {});
  const pct = pr.total ? Math.round(((pr.done ?? 0) / pr.total) * 100) : null;
  const counts = [pr.total ? `${pr.done}/${pr.total}${'unit' in pr && pr.unit ? ` ${pr.unit}` : ''}` : '', pr.passed != null ? `${pr.passed} passed` : '', pr.failed ? `${pr.failed} failed` : ''].filter(Boolean).join(' · ');
  return (
    <div class={`testbar ${p.test}${pr.failed ? ' bad' : ''}`} title={p.label}>
      <div class="tl"><b>{p.test === 'ci' ? 'CI' : 'Testing'}</b><span class="tn">{p.label}</span><span class="tt">{ago(now - p.since)}</span></div>
      <div class={`tb${pct == null ? ' run' : ''}`}><i style={pct == null ? undefined : { width: `${pct}%` }} /></div>
      <div class="tc">{counts ? (p.status ? `${counts} · ${p.status.now}` : counts) : p.status?.now || pr.last || 'running…'}{pct != null && <span class="tp">{pct}%</span>}</div>
      {p.status?.left && <div class="tleft">Left: {p.status.left}</div>}
    </div>
  );
}
