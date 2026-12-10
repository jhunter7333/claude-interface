import { useEffect, useState } from 'preact/hooks';
import type { InstallChange } from '../../shared/types';
import { dash } from '../store';

/** First run: shows exactly what will change in ~/.claude, and applies only on the owner's click. */
export function InstallScreen({ onDone }: { onDone: () => void }) {
  const [changes, setChanges] = useState<InstallChange[] | null>(null);
  useEffect(() => { dash()?.install.plan().then(c => (c.length ? setChanges(c) : onDone())); }, []);
  if (!changes) return null;
  return (
    <div class="modal-bg">
      <div class="modal" style={{ width: 'min(1100px, 90vw)' }}>
        <b>Connect the dashboard to Claude Code</b>
        <p class="dim2">These files change. Each is backed up first (<span class="m">.dash-backup-…</span>). Your existing hooks stay.</p>
        {changes.map(c => (
          <div>
            <div class="m" style={{ fontSize: '12px', margin: '8px 0 4px' }}>{c.file}</div>
            <pre class="diff">{diffLines(c.before, c.after)}</pre>
          </div>
        ))}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button class="key" onClick={onDone}>Not now</button>
          <button class="key darrow" onClick={async () => { await dash()?.install.apply(); onDone(); }}>Apply changes</button>
        </div>
      </div>
    </div>
  );
}

/** Line diff (LCS) with 2 lines of context; "…" between separate hunks. */
export function diffLines(before: string, after: string, context = 2): string {
  const a = before.split('\n'), b = after.split('\n');
  const L = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops: [string, string][] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { ops.push([' ', a[i]]); i++; j++; }
    else if (j < b.length && (i === a.length || L[i][j + 1] >= L[i + 1][j])) ops.push(['+', b[j++]]);
    else ops.push(['−', a[i++]]);
  }
  const keep = ops.map((_, k) => ops.slice(Math.max(0, k - context), k + context + 1).some(o => o[0] !== ' '));
  const out: string[] = [];
  let last = -1;
  ops.forEach((o, k) => {
    if (!keep[k]) return;
    if (last >= 0 && k > last + 1) out.push('…');
    out.push(`${o[0]} ${o[1]}`);
    last = k;
  });
  return out.join('\n');
}
