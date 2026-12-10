// The conversation in the open card (owner 7 Dec, round 15): replies formatted as written, other sessions in blue,
// your messages in teal, tool calls as small chips. Built as elements, never as HTML strings.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ConvoLine } from '../../shared/types';
import { Icon } from './Icon';
import { Grow } from './Grow';
import { dash } from '../store';

/** Files go after the message, escaped the way a terminal drop escapes them, so Claude Code takes them as it takes a
 *  file dragged into its terminal (owner 9 Dec: drop a screenshot into the chat). */
export const attachText = (text: string, paths: string[]) => {
  const files = paths.map(p => p.replace(/([\\ '"()&;$`!*?[\]{}<>|#~])/g, '\\$1')).join(' ');
  return !paths.length ? text : text ? `${text}\n\n${files}` : files;
};
type Drop = { path: string; name: string; url?: string };
const objectUrl = (f: File) => { try { return URL.createObjectURL(f); } catch { return undefined; } };
const dropUrl = (d: Drop) => { if (d.url) try { URL.revokeObjectURL(d.url); } catch { /* gone */ } };

export type LoadConversation = (id: string) => Promise<ConvoLine[]>;

/** **bold** and `code` inside a line. */
export function inline(t: string): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let at = 0, m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (m.index > at) out.push(t.slice(at, m.index));
    out.push(m[1] != null ? <b>{m[1]}</b> : <code>{m[2]}</code>);
    at = m.index + m[0].length;
  }
  if (at < t.length) out.push(t.slice(at));
  return out;
}

const INSIGHT_START = /^`?★ Insight ─+`?$/;
const RULE = /^`?─{8,}`?$/;
/** A message's blocks: paragraphs, bullet and numbered lists, tables, headings and the Insight box. */
export function Blocks({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ComponentChildren[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (INSIGHT_START.test(l.trim())) {
      const body: string[] = []; i++;
      while (i < lines.length && !RULE.test(lines[i].trim())) body.push(lines[i++]);
      i++;
      out.push(<div class="insight"><div class="lbl"><Icon n="spark" />Insight</div><ul>{body.filter(b => b.trim()).map(b => <li>{inline(b.replace(/^\s*[-*]\s+/, ''))}</li>)}</ul></div>);
      continue;
    }
    if (/^\s*\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { const r = lines[i++].trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()); if (!r.every(c => /^:?-+:?$/.test(c))) rows.push(r); }
      const [h, ...body] = rows;
      out.push(<table class="t"><thead><tr>{(h ?? []).map(c => <th>{inline(c)}</th>)}</tr></thead><tbody>{body.map(r => <tr>{r.map(c => <td>{inline(c)}</td>)}</tr>)}</tbody></table>);
      continue;
    }
    if (/^\s*([-*•])\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]\s+/.test(l);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/).test(lines[i])) {
        let item = lines[i++].replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(?:[-*•]|\d+[.)])\s+/.test(lines[i])) item += ' ' + lines[i++].trim();
        items.push(item);
      }
      out.push(ordered ? <ol>{items.map(x => <li>{inline(x)}</li>)}</ol> : <ul>{items.map(x => <li>{inline(x)}</li>)}</ul>);
      continue;
    }
    if (/^\s*#{1,6}\s+/.test(l)) { out.push(<p><b>{l.replace(/^\s*#{1,6}\s+/, '')}</b></p>); i++; continue; }
    // A paragraph always takes its first line, so no line can stall the loop (7 Dec: " # x" matched neither rule and
    // the window ran out of memory).
    const para: string[] = [lines[i++]];
    while (i < lines.length && lines[i].trim() && !/^\s*(\||[-*•]\s|\d+[.)]\s|#{1,6}\s)/.test(lines[i]) && !INSIGHT_START.test(lines[i].trim())) para.push(lines[i++]);
    out.push(<p>{inline(para.join(' '))}</p>);
  }
  return <>{out}</>;
}

/** A message from another session arrives as a user line; it is shown as that session speaking. */
export function peerOf(text: string): { from: string; body: string } | null {
  const m = text.match(/<cross-session-message[^>]*from-name="([^"]+)"[^>]*>([\s\S]*?)(?:<\/cross-session-message>|$)/);
  return m ? { from: m[1], body: m[2].trim().replace(/^[A-Z0-9_-]+ → [A-Z0-9_-]+:\s*/, '') } : null;
}

const toolIcon = (t: string) => /^(Bash|bash)/.test(t) ? 'term' : /^(Read|Edit|Write)/.test(t) ? 'file' : /chrome|WebFetch|WebSearch/i.test(t) ? 'globe' : /Message/.test(t) ? 'msg' : 'term';

export function ConvoView({ lines, name, withTools }: { lines: ConvoLine[]; name: string; withTools: boolean }) {
  const out: ComponentChildren[] = [];
  let tools: string[] = [];
  const flush = () => { if (tools.length && withTools) out.push(<div class="tools">{tools.map(t => <span class="tool"><Icon n={toolIcon(t)} size={12} />{t}</span>)}</div>); tools = []; };
  for (const l of lines) {
    if (l.who === 'tool') { tools.push(l.text); continue; }
    flush();
    const time = new Date(l.at).toTimeString().slice(0, 5);
    const peer = l.who === 'you' ? peerOf(l.text) : null;
    if (peer) out.push(<div class="msg peer"><div class="who"><Icon n="msg" size={12} />{peer.from} → {name}<time>{time}</time></div><div class="body">{peer.body}</div></div>);
    else if (l.who === 'you') out.push(<div class="msg you"><div class="who">YOU<time>{time}</time></div><div class="body">{l.text}</div></div>);
    else out.push(<div class="msg claude"><div class="who">{name}<time>{time}</time></div><div class="body"><Blocks text={l.text} /></div></div>);
  }
  flush();
  return <>{out}</>;
}

type Tab = 'msgs' | 'tools' | 'term';

/**
 * A session's conversation, polled every 3 s while open. For a session the app runs (owner 7 Dec) it also has a reply box
 * and a Terminal tab: the terminal stays mounted behind it, and a waiting permission or choice prompt opens it.
 */
/** The same message, give or take spacing and line breaks (Claude Code stores a paste with them changed). */
const norm = (t: string) => t.replace(/\s+/g, ' ').trim();
export const sameText = (a: string, b: string) => { const x = norm(a), y = norm(b); return x === y || (x.length > 80 && y.length > 80 && x.slice(0, 80) === y.slice(0, 80)); };

export function Conversation({ id, name, load, stamp, terminal, prompt = false, onSend, working = false, doing = "", termTitle = '', choice, onInterrupt,
  filePath = (f: File) => dash()?.pathForFile(f) ?? '', saveImage = (data: ArrayBuffer, type: string) => dash()?.saveDrop?.(data, type) ?? Promise.resolve('') }: {
  id: string; name: string; load: LoadConversation; /** Changes whenever the session does: reload then (owner 10 Dec). */ stamp?: number; terminal?: ComponentChildren; prompt?: boolean; /** Claude Code's question box, answered here in place of the message box (owner 7 Dec). */ choice?: ComponentChildren;
  /** Send now: interrupt so a queued message goes in at once (owner 8 Dec). */ onInterrupt?: () => unknown; onSend?: (text: string, o?: { files: boolean }) => unknown; /** The terminal's own title, shown on its tab. */ termTitle?: string;
  /** The session is mid-turn: show that a reply is on its way. */ working?: boolean;
  /** A dropped file's path, and a pasted image saved to a file (owner 9 Dec); the app's own by default. */
  filePath?: (f: File) => string; saveImage?: (data: ArrayBuffer, type: string) => Promise<string>;
  /** What it is doing, as Claude Code's spinner says it (owner 7 Dec). */ doing?: string;
}) {
  const [lines, setLines] = useState<ConvoLine[]>([]);
  const [tab, setTab] = useState<Tab>(terminal && prompt ? 'term' : 'msgs');
  const [draft, setDraft] = useState('');
  const [refused, setRefused] = useState('');
  // Sent but not yet in the session's record: shown at once, marked sending (owner 7 Dec: it took ~3 s to appear).
  const [sent, setSent] = useState<{ text: string; at: number }[]>([]);
  const pullNow = useRef<() => void>(() => {});
  // Waiting for the reply to the last message sent: the dots stay until it is in the conversation (owner 7 Dec: the dots
  // went away and the reply came seconds later).
  const [awaiting, setAwaiting] = useState<{ text: string; at: number } | null>(null);
  // Sent while it was already working, so it waits in Claude Code's queue: Send now can interrupt for it (owner 8 Dec).
  const [queued, setQueued] = useState<number | null>(null);
  useEffect(() => { if (!working) setQueued(null); }, [working]);
  // Messages that arrive after the first load slide in; the first load does not animate (owner 7 Dec).
  const [live, setLive] = useState(false);
  useEffect(() => { if (lines.length && !live) { const t = setTimeout(() => setLive(true), 50); return () => clearTimeout(t); } }, [lines.length]);
  useEffect(() => { if (terminal && prompt) setTab('term'); }, [prompt]);
  const withTools = tab === 'tools';
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    let live = true;
    const pull = () => void load(id).then(l => { if (live) setLines(l); }).catch(() => {});
    pullNow.current = pull;
    pull();
    const t = setInterval(pull, 3000);
    return () => { live = false; clearInterval(t); };
  }, [id]);
  // The board hears of new lines at once now; reload then rather than waiting for the 3-second timer, which stays as a backup.
  useEffect(() => { if (stamp != null) pullNow.current(); }, [stamp]);
  useLayoutEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; }, [lines, tab, sent, working, awaiting]);
  // Dropped or pasted files, sent after the message as their paths (owner 9 Dec).
  const [files, setFiles] = useState<Drop[]>([]);
  const [over, setOver] = useState(false);
  const addFiles = async (list: File[]) => {
    for (const f of list) {
      let path = '';
      // Images are always copied by the app first: a pasted one has no file, and the screenshot thumbnail's file sits
      // in a folder other apps cannot read and is deleted when the thumbnail goes (owner 9 Dec).
      if (f.type.startsWith('image/')) path = await Promise.resolve(f.arrayBuffer()).then(b => saveImage(b, f.type)).catch(() => '');
      if (!path) try { path = filePath(f); } catch { /* no path */ }
      if (!path) continue;
      const d: Drop = { path, name: f.name || path.split('/').pop() || 'file', url: f.type.startsWith('image/') ? objectUrl(f) : undefined };
      setFiles(x => (x.some(y => y.path === d.path) ? x : [...x, d]));
    }
  };
  const isFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const send = () => {
    const typed = draft.trim();
    if ((!typed && !files.length) || !onSend) return;
    const t = attachText(typed, files.map(f => f.path));
    const kept = files;
    const at = Date.now();
    setDraft(''); setRefused(''); setFiles([]); stick.current = true;
    setSent(x => [...x, { text: t, at }]); setAwaiting({ text: t, at });
    if (working) setQueued(at);
    // Refused (say a prompt is open): say why and put the text back, never a "sending" that never ends (owner 7 Dec).
    void Promise.resolve(kept.length ? onSend(t, { files: true }) : onSend(t)).then(r => {
      const no = r && typeof r === 'object' && (r as { ok?: boolean }).ok === false ? (r as { reason?: string }).reason ?? 'not sent' : '';
      if (!no) return;
      setSent(x => x.filter(m => m.at !== at)); setAwaiting(a => (a?.at === at ? null : a)); setQueued(q => (q === at ? null : q));
      setDraft(d => d || typed); setFiles(f => (f.length ? f : kept)); setRefused(no);
      return;
    }).catch(() => {});
    setTimeout(() => kept.forEach(dropUrl), 60_000);
    for (const ms of [400, 1200]) setTimeout(() => pullNow.current(), ms);
  };
  // A sent message leaves the "sending" list once the session's record shows it. Matched loosely: a pasted message
  // comes back with its line breaks and spacing changed (owner 7 Dec: "sending" stayed after the reply came), and any
  // message of yours recorded after the send counts too.
  const yours = lines.filter(l => l.who === 'you');
  const has = (m: { text: string; at: number }) => yours.some(l => sameText(l.text, m.text) || l.at >= m.at - 5000);
  const waiting = sent.filter(m => !has(m));
  useEffect(() => { if (waiting.length !== sent.length) setSent(waiting); }, [lines]);
  // Claude Code takes a queued message in between steps while it keeps working; once the record shows it, it has gone,
  // so the Send now note goes too (owner 9 Dec: it stayed after the message was in).
  useEffect(() => { if (queued != null && yours.some(l => l.at >= queued - 5000)) setQueued(null); }, [lines]);
  useEffect(() => {
    if (!awaiting) return;
    const i = lines.map(l => l.who === 'you' && (sameText(l.text, awaiting.text) || l.at >= awaiting.at - 5000)).lastIndexOf(true);
    if ((i >= 0 && lines.slice(i + 1).some(l => l.who === 'claude')) || Date.now() - awaiting.at > 15 * 60_000) setAwaiting(null);
  }, [lines]);
  const thinking = working || waiting.length > 0 || !!awaiting;
  const tabBtn = (t: Tab, label: string) => <button class={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{label}</button>;
  return (
    // The whole conversation takes drops (owner 9 Dec), not only the message box; the Terminal tab keeps its own.
    <div class={`cv${over ? ' over' : ''}`}
      onDragOver={onSend && tab !== 'term' ? (e => { if (isFiles(e)) { e.preventDefault(); setOver(true); } }) : undefined}
      onDragLeave={e => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={onSend && tab !== 'term' ? (e => { e.preventDefault(); setOver(false); void addFiles(Array.from(e.dataTransfer?.files ?? [])); }) : undefined}>
      {over && <div class="dropzone" aria-hidden="true"><span>Drop to attach</span></div>}
      <div class="cvh"><span class="lbl">Conversation</span>
        <span class="seg">{tabBtn('msgs', 'Messages')}{tabBtn('tools', 'With tools')}{terminal && tabBtn('term', 'Terminal')}</span>
        {terminal && tab === 'term' && termTitle && <span class="ttl" title={termTitle}>{termTitle}</span>}
</div>
      {/* A permission prompt waits in its terminal (owner 7 Dec: make it plain where to go). */}
      {terminal && prompt && (tab !== 'term'
        ? <button class="permbar" onClick={() => setTab('term')}><span>Needs permission: answer it in the Terminal tab</span><b>Go to Terminal ›</b></button>
        : <div class="permbar" role="status"><span>Needs permission: answer it below, then it carries on</span></div>)}
      {tab !== 'term' && (
        <div class={live ? 'msgs live' : 'msgs'} ref={box} onScroll={e => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}>
          {lines.length === 0 && !waiting.length ? <div class="dim2">No conversation seen yet.</div> : <ConvoView lines={lines} name={name.toUpperCase()} withTools={withTools} />}
          {waiting.map(m => <div class="msg you pending"><div class="who">YOU<time>sending…</time></div><div class="body">{m.text}</div></div>)}
          {thinking && <div class="typing" aria-live="polite"><span class="dots"><i /><i /><i /></span><span class="tx" key={waiting.length ? 'sending' : doing || 'w'}>{waiting.length ? 'sending' : doing ? `${doing}…` : `${name} is working`}</span></div>}
          {queued != null && working && onInterrupt && <div class="sendnow"><span>Your message goes in when this step ends.</span>
            <button class="key" title="Stops the step it is on (like Esc), so your message goes in at once" onClick={() => { setQueued(null); void Promise.resolve(onInterrupt()).then(r => { const x = r as { ok?: boolean; reason?: string } | undefined; if (x && x.ok === false) setRefused(x.reason || 'not interrupted'); }); }}>Stop &amp; send now</button></div>}
        </div>
      )}
      {terminal && <div class="termwrap" style={{ display: tab === 'term' ? 'flex' : 'none' }}>{terminal}</div>}
      {choice && tab !== 'term' && <div class="cvq">{choice}</div>}
      {onSend && tab !== 'term' && refused && <div class="refused" role="status">Not sent: {refused}</div>}
      {onSend && tab !== 'term' && !choice && (
        <div class={`reply${files.length ? ' has' : ''}`}>
          {files.length > 0 && <div class="drops">{files.map(f => (
            <span class="drop" key={f.path} title={f.path}>{f.url ? <img src={f.url} alt="" /> : <i class="ft">{(f.name.split('.').pop() ?? '').slice(0, 4)}</i>}
              <span>{f.name}</span><button class="rm" aria-label={`Remove ${f.name}`} onClick={() => { dropUrl(f); setFiles(x => x.filter(y => y !== f)); }}>×</button></span>))}</div>}
          <Grow placeholder={`Message ${name}… (Enter sends, Shift+Enter for a new line, drop or paste files)`} value={draft} onValue={setDraft} onSend={send} max={280}
            onPaste={e => {
              const fs = Array.from(e.clipboardData?.items ?? []).filter(i => i.kind === 'file').map(i => i.getAsFile()).filter((f): f is File => !!f);
              if (!fs.length) return;
              e.preventDefault(); void addFiles(fs);
            }} />
          <button class="key darrow" disabled={!draft.trim() && !files.length} onClick={send}><kbd>↵</kbd>Send</button>
        </div>
      )}
    </div>
  );
}
