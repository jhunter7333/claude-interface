// The phone's listener (owner 10 Dec): 127.0.0.1 only, reached from the phone through `tailscale serve`. Not the hook
// server. Its only writes save a paired phone's push address and change the to-do list and notes; nothing here reaches a session.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Phones, PhoneSub } from './devices';
import type { Todo, TodoOp } from '../../shared/types';
import { loader, manifest, page, sw, widget } from './page';
import { ICON_PNG } from './icon';

export interface PhoneServerOpts { port: number; phones: Phones; status: () => unknown; publicKey: string; /** The address the phone uses, seen when it pairs. */ onHost?: (host: string) => void;
  /** Decisions on the phone (owner 10 Dec): one validated answer at a time; the first answer wins. */ decisions?: { answer(op: PhoneDecisionOp): { ok: true } | { ok: false; reason: 'gone' | 'bad' } };
  /** To do on the phone (owner 10 Dec): today's 3, the inbox and the notes. */ todo?: { get(): { todos: Todo[]; notes: string }; op(o: TodoOp): void; notes(t: string): void } }

export interface PhoneDecisionOp { id: string; text: string; rule: boolean; undo: boolean }
const MAX_TEXT = 2000, MAX_NOTES = 100_000;
const isId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{1,40}$/.test(x);
const isText = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= MAX_TEXT;
const isList = (x: unknown): x is 'today' | 'inbox' => x === 'today' || x === 'inbox';
/** The only changes a phone may make, rebuilt field by field so nothing else gets through. Ticking deletes, as on the Mac. */
export function phoneTodoOp(b: any): TodoOp | null {
  if (!b || typeof b !== 'object') return null;
  switch (b.op) {
    case 'add': return isText(b.text) ? { op: 'add', text: b.text.trim(), list: isList(b.list) ? b.list : 'inbox' } : null;
    case 'edit': return isId(b.id) && isText(b.text) ? { op: 'edit', id: b.id, text: b.text.trim() } : null;
    case 'move': return isId(b.id) && isList(b.list) ? { op: 'move', id: b.id, list: b.list, ...(Number.isInteger(b.index) && b.index >= 0 && b.index < 1000 ? { index: b.index } : {}) } : null;
    case 'remove': return isId(b.id) ? { op: 'remove', id: b.id } : null;
    case 'restore': {
      const t = b.todo;
      if (!t || !isId(t.id) || !isText(t.text) || !isList(t.list) || !Number.isFinite(t.at) || !Number.isInteger(b.index) || b.index < 0 || b.index >= 1000) return null;
      return { op: 'restore', todo: { id: t.id, text: t.text, list: t.list, at: t.at, ...(typeof t.sentTo === 'string' && t.sentTo.length <= 200 && Number.isFinite(t.sentAt) ? { sentTo: t.sentTo, sentAt: t.sentAt } : {}) }, index: b.index };
    }
    default: return null;
  }
}

/** The only answer a phone may send, rebuilt field by field: a decision id (`decide` makes them), the text, and two flags. */
export function phoneDecisionOp(b: any): PhoneDecisionOp | null {
  if (!b || typeof b !== 'object') return null;
  if (typeof b.id !== 'string' || !/^\d{8}-\d{4}-[0-9a-f]{4}$/.test(b.id) || !isText(b.text)) return null;
  return { id: b.id, text: b.text.trim(), rule: b.rule === true, undo: b.undo === true };
}

const readBody = (q: IncomingMessage, max = 8192) => new Promise<string>((ok, fail) => {
  let b = '';
  q.on('data', c => { b += c; if (b.length > max) { fail(new Error('too big')); q.destroy(); } });
  q.on('end', () => ok(b)); q.on('error', fail);
});
const json = (t: string) => { try { return JSON.parse(t); } catch { return null; } };

export function startPhoneServer(o: PhoneServerOpts): Promise<{ port: number; close(): Promise<void> }> {
  // This build of the page and its worker: the page compares it and reloads when it changes.
  const ver = createHash('sha256').update(page(o.publicKey) + sw()).digest('hex').slice(0, 12);
  const srv = createServer(async (q: IncomingMessage, r: ServerResponse) => {
    const send = (code: number, type: string, body: string | Buffer = '') => { r.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(body); };
    try {
      const url = new URL(q.url ?? '/', 'http://x'), path = url.pathname, m = q.method ?? 'GET';
      // Only its own page may call it: a request from any other site is refused (no CORS either).
      const origin = q.headers.origin, host = String(q.headers['x-forwarded-host'] ?? q.headers.host ?? '');
      if (origin && origin !== `https://${host}` && origin !== `http://${host}`) return send(403, 'text/plain', 'refused');
      const statics: Record<string, [string, () => string | Buffer]> = {
        '/icon.png': ['image/png', () => ICON_PNG],
        '/': ['text/html; charset=utf-8', () => page(o.publicKey, ver)], '/version': ['text/plain', () => ver], '/sw.js': ['text/javascript', sw],
        '/manifest.webmanifest': ['application/manifest+json', manifest], '/widget.js': ['text/plain; charset=utf-8', () => loader(host)], '/widget-main.js': ['text/plain; charset=utf-8', () => widget(host)],
      };
      const token = q.headers['x-dash-token'] as string | undefined;
      if (statics[path]) return m === 'GET' ? send(200, statics[path][0], statics[path][1]()) : send(405, 'text/plain');
      if (path === '/status') {
        if (m !== 'GET') return send(405, 'text/plain');
        return o.phones.check(token) ? send(200, 'application/json', JSON.stringify(o.status())) : send(401, 'text/plain', 'pair first');
      }
      if (path === '/todo' && o.todo) {
        if (m !== 'GET' && m !== 'POST') return send(405, 'text/plain');
        if (!o.phones.check(token)) return send(401, 'text/plain', 'pair first');
        if (m === 'POST') { const op = phoneTodoOp(json(await readBody(q))); if (!op) return send(400, 'text/plain', 'bad'); o.todo.op(op); }
        return send(200, 'application/json', JSON.stringify(o.todo.get()));
      }
      if (path === '/decision' && o.decisions) {
        if (m !== 'POST') return send(405, 'text/plain');
        if (!o.phones.check(token)) return send(401, 'text/plain', 'pair first');
        const op = phoneDecisionOp(json(await readBody(q)));
        if (!op) return send(400, 'text/plain', 'bad');
        const r = o.decisions.answer(op);
        return r.ok ? send(200, 'application/json', '{"ok":true}') : send(r.reason === 'gone' ? 409 : 400, 'text/plain', r.reason === 'gone' ? 'already answered' : 'bad');
      }
      if (path === '/notes' && o.todo) {
        if (m !== 'POST') return send(405, 'text/plain');
        if (!o.phones.check(token)) return send(401, 'text/plain', 'pair first');
        const b = json(await readBody(q, MAX_NOTES + 1000));
        if (!b || typeof b.text !== 'string' || b.text.length > MAX_NOTES) return send(400, 'text/plain', 'bad');
        o.todo.notes(b.text);
        return send(204, 'text/plain');
      }
      if (path === '/pair') {
        if (m !== 'POST') return send(405, 'text/plain');
        const b = json(await readBody(q));
        const t = b && o.phones.pair(String(b.code ?? ''), String(b.name ?? 'Phone'));
        if (t) o.onHost?.(host);
        return t ? send(200, 'application/json', JSON.stringify({ token: t })) : send(403, 'text/plain', 'wrong or old code');
      }
      if (path === '/subscribe') {
        if (m !== 'POST') return send(405, 'text/plain');
        if (!o.phones.check(token)) return send(401, 'text/plain', 'pair first');
        const s = json(await readBody(q)) as PhoneSub | null;
        if (!s || typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return send(400, 'text/plain', 'bad');
        o.phones.subscribe(token!, { endpoint: s.endpoint, keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) } });
        return send(204, 'text/plain');
      }
      send(404, 'text/plain', 'not found');
    } catch { if (!r.headersSent) send(400, 'text/plain', 'bad'); }
  });
  return new Promise((ok, fail) => {
    srv.once('error', fail);
    srv.listen(o.port, '127.0.0.1', () => ok({ port: (srv.address() as AddressInfo).port, close: () => new Promise(c => srv.close(() => c())) }));
  });
}
