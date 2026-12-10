import { open, stat } from 'node:fs/promises';
import type { TranscriptEntry } from '../shared/types';
export type { TranscriptEntry };

const textOf = (c: unknown): string => {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.filter((x: any) => x?.type === 'text').map((x: any) => x.text).join('\n');
  return '';
};

/** What Claude Code shows as a short "summary" line: saved as thinking text (owner 10 Dec: the Messages tab missed these
 *  replies). Hidden reasoning is saved empty; anything long is left out in case real reasoning is ever saved. */
const summaryOf = (c: any[]): string => c.filter(x => x?.type === 'thinking' && typeof x.thinking === 'string')
  .map(x => x.thinking.trim()).filter(t => t && t.length <= 1000).join('\n\n');

/** Background-task finish notices inside a message: by tool-use id and/or task id. */
function notices(text: string, at: number): TranscriptEntry[] {
  const out: TranscriptEntry[] = [];
  for (const m of text.matchAll(/<task-notification>[\s\S]*?<\/task-notification>/g)) {
    const tag = (k: string) => m[0].match(new RegExp(`<${k}>([^<]+)</${k}>`))?.[1]?.trim();
    const toolUseId = tag('tool-use-id'); const taskId = tag('task-id'); const status = tag('status');
    if (status && (toolUseId || taskId)) out.push({ t: 'notify', ...(toolUseId ? { toolUseId } : {}), ...(taskId ? { taskId } : {}), status, at });
  }
  return out;
}

/** One JSONL line → zero or more entries. Never throws. */
export function parseLine(line: string): TranscriptEntry[] {
  let o: any;
  try { o = JSON.parse(line); } catch { return []; }
  if (!o || typeof o !== 'object' || o.isSidechain) return [];
  const at = o.timestamp ? Date.parse(o.timestamp) || 0 : 0;
  const out: TranscriptEntry[] = [];
  if (o.type === 'ai-title' && o.aiTitle) return [{ t: 'title', title: o.aiTitle, at }];
  if (o.sessionId && o.cwd) out.push({ t: 'meta', sessionId: o.sessionId, cwd: o.cwd, gitBranch: o.gitBranch, entrypoint: o.entrypoint, at });

  // A message typed while the session works is stored as a queued command, not a user line (owner 7 Dec: missing messages).
  const q = o.type === 'attachment' ? o.attachment : null;
  if (q?.type === 'queued_command' && q.origin?.kind === 'human' && typeof q.prompt === 'string' && q.prompt.trim()) out.push({ t: 'user', text: q.prompt, at });
  if (o.type === 'user' && o.message) {
    const c = o.message.content;
    if (Array.isArray(c) && c.some((x: any) => x?.type === 'tool_result')) {
      for (const r of c.filter((x: any) => x?.type === 'tool_result')) {
        const bgPath = typeof o.toolUseResult?.backgroundOutputPath === 'string' ? o.toolUseResult.backgroundOutputPath : typeof o.toolUseResult?.outputFile === 'string' ? o.toolUseResult.outputFile : undefined;
        const tr = o.toolUseResult; const bgId = typeof tr?.agentId === 'string' ? tr.agentId : typeof tr?.backgroundTaskId === 'string' ? tr.backgroundTaskId : undefined;
        out.push({ t: 'toolResult', toolUseId: r.tool_use_id, text: textOf(r.content), isError: !!r.is_error, at, ...(bgPath ? { bgPath } : {}), ...(bgId ? { bgId } : {}) });
      }
    } else if (!o.isMeta) {
      const text = textOf(c);
      if (text) out.push({ t: 'user', text, at });
      out.push(...notices(text, at));
    }
  } else if (o.type === 'assistant' && o.message) {
    const c: any[] = Array.isArray(o.message.content) ? o.message.content : [];
    const u = o.message.usage;
    out.push({
      t: 'assistant', at,
      text: [summaryOf(c), textOf(c)].filter(Boolean).join('\n\n'),
      tools: c.filter(x => x?.type === 'tool_use').map(x => ({ id: x.id, name: x.name, input: x.input })),
      usageTokens: u ? (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) : null,
      // What the reply cost, in input-token terms (API price ratios): a cache read a tenth, a cache write 1.25, output 5.
      ...(u ? { cost: (u.input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0) + 1.25 * (u.cache_creation_input_tokens ?? 0) + 5 * (u.output_tokens ?? 0) } : {}),
      ...(typeof o.message.model === 'string' && o.message.model.startsWith('claude') ? { model: o.message.model } : {}),
    });
  } else if (o.type === 'attachment' && o.attachment?.commandMode === 'task-notification' && typeof o.attachment.prompt === 'string') {
    out.push(...notices(o.attachment.prompt, at)); // a notice that arrived mid-turn
  } else if (o.type === 'system') {
    if (o.subtype === 'away_summary' && o.content) out.push({ t: 'away', text: String(o.content), at });
    if (o.subtype === 'turn_duration' || o.subtype === 'stop_hook_summary') out.push({ t: 'turnEnd', at });
  }
  return out;
}

const parseChunk = (s: string) => s.split('\n').flatMap(l => (l ? parseLine(l) : []));

/** Incremental reader: each read() returns only entries added since the last one. */
export class Tail {
  private offset = 0;
  private partial = '';
  constructor(readonly path: string, startAt = 0) { this.offset = startAt; }

  async read(): Promise<TranscriptEntry[]> {
    const size = (await stat(this.path)).size;
    if (size < this.offset) { this.offset = 0; this.partial = ''; } // file replaced
    if (size === this.offset) return [];
    const fh = await open(this.path, 'r');
    try {
      const buf = Buffer.alloc(size - this.offset);
      await fh.read(buf, 0, buf.length, this.offset);
      this.offset = size;
      const text = this.partial + buf.toString('utf8');
      const cut = text.lastIndexOf('\n');
      this.partial = text.slice(cut + 1);
      return cut < 0 ? [] : parseChunk(text.slice(0, cut));
    } finally { await fh.close(); }
  }
}

/** On start: parse only the last maxBytes, dropping the first (partial) and a torn last line. */
export async function readRecent(path: string, maxBytes = 2_000_000, stats?: { bytes: number }): Promise<TranscriptEntry[]> {
  const size = (await stat(path)).size;
  const start = Math.max(0, size - maxBytes);
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    if (stats) stats.bytes = buf.length;
    let text = buf.toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
    const cut = text.lastIndexOf('\n');
    return cut < 0 ? [] : parseChunk(text.slice(0, cut));
  } finally { await fh.close(); }
}
