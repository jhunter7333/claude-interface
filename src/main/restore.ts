import type { Registry } from './registry';
import type { Store } from './store';
import type { PtyHub } from './pty';

/** On start: re-attach clients for terminals left expanded (keyed by tmux name) whose tmux session is still alive. Never starts anything. */
export function restoreTerminals(registry: Pick<Registry, 'snapshot'>, store: Store, pty: Pick<PtyHub, 'attach'>, cols = 200, rows = 50): void {
  const ui = store.get().ui ?? {};
  for (const s of registry.snapshot().sessions) {
    if (s.owned && s.tmuxName && ui[s.tmuxName]?.expanded) pty.attach(s.tmuxName, s.tmuxName, cols, rows);
  }
}
