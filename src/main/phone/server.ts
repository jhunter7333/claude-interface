// The phone's read-only listener (owner 10 Dec): 127.0.0.1 only, reached from the phone through `tailscale serve`. Not the
// hook server. Its only write saves a paired phone's push address; nothing here reaches a session.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Phones, PhoneSub } from './devices';
import { loader, manifest, page, sw, widget } from './page';
import { ICON_PNG } from './icon';

export interface PhoneServerOpts { port: number; phones: Phones; status: () => unknown; publicKey: string; /** The address the phone uses, seen when it pairs. */ onHost?: (host: string) => void }

const readBody = (q: IncomingMessage) => new Promise<string>((ok, fail) => {
  let b = '';
  q.on('data', c => { b += c; if (b.length > 8192) { fail(new Error('too big')); q.destroy(); } });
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
