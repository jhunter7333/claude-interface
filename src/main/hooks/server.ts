import { createServer } from 'node:http';
import type { SourceEvent } from '../../shared/types';

export const PREFERRED_PORT = 47821;

/** Receives Claude Code http hooks on 127.0.0.1. Always answers 200 at once; never blocks Claude. */
/** Only posts carrying this install's token, with a JSON body and no browser Origin, are accepted (a web page cannot forge hooks). */
/** `extra` answers other paths first (the shared queues' /q/ routes, with their own token); false hands back. */
export function startHookServer(onEvent: (e: SourceEvent) => void, port = PREFERRED_PORT, token: string, extra?: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => boolean): Promise<{ port: number; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    if (extra?.(req, res)) return;
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method !== 'POST' || url.pathname !== '/hook') { res.writeHead(404).end(); return; }
    const ctype = String(req.headers['content-type'] ?? '');
    if (url.searchParams.get('k') !== token || req.headers.origin || !ctype.startsWith('application/json')) { res.writeHead(403).end(); req.resume(); return; }
    const bind = url.searchParams.get('dash');
    let body = '';
    req.on('data', c => { body += c; if (body.length > 8_000_000) req.destroy(); });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
      try {
        const p = JSON.parse(body);
        if (p && typeof p.hook_event_name === 'string' && typeof p.session_id === 'string') {
          onEvent({ kind: 'hook', event: p.hook_event_name, sessionId: p.session_id, at: Date.now(), payload: bind ? { ...p, dash_tmux: bind } : p });
        }
      } catch { /* ignore bad bodies */ }
    });
  });
  const listen = (p: number) => new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(p, '127.0.0.1', () => resolve((server.address() as any).port));
  });
  return listen(port).catch(() => listen(0)).then(actual => ({
    port: actual,
    close: () => new Promise<void>(r => server.close(() => r())),
  }));
}
