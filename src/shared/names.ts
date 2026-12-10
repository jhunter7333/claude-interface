import type { Forecast, Session } from './types';

const SMALL = new Set(['a', 'an', 'the', 'for', 'of', 'to', 'and', 'in', 'on', 'with', 'at', 'by', 'from']);

/** Claude Code's own title, tidied (owner 8 Dec): no "Claude Code", small words dropped, Title Case, at most four words. */
export function tidyTitle(t: string | null | undefined, max = 4): string {
  const words = String(t ?? '').replace(/^\s*claude\s+code\b[:\s-]*/i, '').split(/\s+/).filter(Boolean);
  const kept = words.filter((w, i) => i === 0 || !SMALL.has(w.toLowerCase()));
  return kept.slice(0, max).map(w => (/[A-Z].*[A-Z]|\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ');
}

/** The one name every view uses (owner 8 Dec: names were long and never changed). A name you gave wins; otherwise the
 *  summary's short name for the current work; otherwise Claude Code's title, tidied. */
export function displayName(s: Pick<Session, 'id' | 'name' | 'project' | 'peerName' | 'peerNamed' | 'summary'> & { titled?: boolean }): string {
  if (s.peerNamed && s.peerName) return s.peerName;
  if (s.name && !s.titled) return s.name;
  return s.summary?.short || tidyTitle(s.name) || s.project || s.peerName || s.id.slice(0, 8);
}

/** "claude-opus-5-5" → "Opus 5.5", "claude-haiku-4-5-20251001" → "Haiku 4.5"; '' for anything else (owner 8 Dec). */
export function modelLabel(id: string | undefined | null): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?=$|-\d{8}|\[)/.exec(id ?? '');
  if (!m) return '';
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
}

/** "lasts until reset · Fri 1 am" or "runs out Thu ~3 pm · resets Fri 1 am", in local time rounded to the hour. */
export function forecastLine(f: Forecast, now: number): string {
  const when = (t: number) => {
    const d = new Date(Math.round(t / 3_600_000) * 3_600_000);
    const h = d.getHours(), hh = h % 12 || 12, ap = h < 12 ? 'am' : 'pm';
    const day = d.toDateString() === new Date(now).toDateString() ? 'today' : d.toLocaleDateString('en-AU', { weekday: 'short' });
    return { day, hour: `${hh} ${ap}` };
  };
  const r = when(f.resetsAt);
  if (f.lasts || f.runsOutAt == null) return `lasts until reset · ${r.day} ${r.hour}`;
  const o = when(f.runsOutAt);
  return `runs out ${o.day} ~${o.hour} · resets ${r.day} ${r.hour}`;
}

// Sessions call each other by Claude Code's own names ("acme-repo-0d"); every text the board shows uses the names on
// the cards ("Signup Speed Review") instead (owner 9 Dec).
export interface NameMap { re: RegExp; to: Map<string, string> }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Each session's Claude Code name → its card name, where they differ. Null when there is nothing to rename. */
export function nameMap(sessions: Parameters<typeof displayName>[0][]): NameMap | null {
  const to = new Map<string, string>();
  for (const s of sessions) {
    const peer = s.peerName?.trim(), shown = displayName(s);
    if (peer && shown && peer.toLowerCase() !== shown.toLowerCase()) to.set(peer.toLowerCase(), shown);
  }
  if (!to.size) return null;
  // Longest first, whole names only: "acme-repo-0d" never matches inside "acme-repo-0dx".
  const alts = [...to.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
  return { re: new RegExp(`(?<![\\w-])(?:${alts})(?![\\w-])`, 'gi'), to };
}

export const realNames = (text: string, m: NameMap | null): string =>
  m && text ? text.replace(m.re, x => m.to.get(x.toLowerCase()) ?? x) : text;

/** Identities, paths and keys: never shown as prose, so never renamed. */
const KEEP = new Set(['id', 'name', 'peerName', 'tmuxName', 'cwd', 'project', 'messaged', 'branch', 'state', 'askKind', 'role', 'kind', 'toolId', 'sessionId']);
function walk(v: unknown, m: NameMap): unknown {
  if (typeof v === 'string') return realNames(v, m);
  if (Array.isArray(v)) return v.map(x => walk(x, m));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = KEEP.has(k) || /path$/i.test(k) ? x : walk(x, m);
    return out;
  }
  return v;
}

/** The sessions with every shown text renamed; the same array when no session has a different Claude Code name. */
export function withRealNames<T extends Session>(sessions: T[]): T[] {
  const m = nameMap(sessions);
  return m ? sessions.map(s => walk(s, m) as T) : sessions;
}

/** The session the top bar's Support button opens: started in this app's repo, where CLAUDE.md tells it what the app is (owner 9 Dec). */
export const SUPPORT_NAME = 'Dashboard support';
export const openSupport = (sessions: Session[]): Session | undefined =>
  sessions.find(s => !s.closedAt && !s.ended && displayName(s) === SUPPORT_NAME);

/** The Decisions session (owner 10 Dec): the drawer's "Talk them through" opens the one already on the board, else starts one. */
export const DECISIONS_NAME = 'Decisions';
export const openDecisions = (sessions: Session[]): Session | undefined =>
  sessions.find(s => !s.closedAt && !s.ended && (displayName(s) === DECISIONS_NAME || (s as { kind?: string }).kind === 'Decisions'));
