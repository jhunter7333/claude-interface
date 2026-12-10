import type { Todo, TodoList, TodoOp } from './types';

/** Today holds at most this many (owner 10 Dec: "today's 3" keeps the day realistic). */
export const TODAY_MAX = 3;
const WEEK = 7 * 24 * 3600_000;

const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const room = (l: Todo[], skip?: string) => l.filter(t => t.list === 'today' && t.id !== skip).length < TODAY_MAX;

/** Puts t into its list at index (default: the top), keeping every other item's order. */
function place(l: Todo[], t: Todo, index = 0): Todo[] {
  const rest = l.filter(x => x.id !== t.id);
  const same = rest.filter(x => x.list === t.list);
  const before = same[Math.max(0, Math.min(index, same.length)) ] ?? null;
  const at = before ? rest.indexOf(before) : (same.length ? rest.indexOf(same[same.length - 1]) + 1 : rest.length);
  return [...rest.slice(0, at), t, ...rest.slice(at)];
}

/** One change to the list. Pure: returns a new list; done items older than a week fall off. */
export function applyTodo(list: Todo[], o: TodoOp, now: number, newId: () => string): Todo[] {
  const l = list.filter(t => t.list !== 'done' || now - (t.doneAt ?? t.at) < WEEK);
  const find = (id: string) => l.find(t => t.id === id);
  switch (o.op) {
    case 'add': {
      const text = o.text.trim();
      if (!text) return l;
      const want: TodoList = o.list === 'today' && room(l) ? 'today' : 'inbox';
      const t: Todo = { id: newId(), text, list: want, at: now };
      return want === 'today' ? place(l, t, l.filter(x => x.list === 'today').length) : place(l, t, 0);
    }
    case 'edit': {
      const t = find(o.id); const text = o.text.trim();
      return t && text ? l.map(x => (x.id === o.id ? { ...x, text } : x)) : l;
    }
    case 'move': {
      const t = find(o.id);
      if (!t || (o.list === 'today' && !room(l, t.id))) return l;
      const moved: Todo = { ...t, list: o.list, ...(o.list === 'done' ? { doneAt: t.doneAt ?? now } : { doneAt: undefined }) };
      return place(l, moved, o.index ?? (o.list === 'today' ? TODAY_MAX : 0));
    }
    case 'tick': {
      const t = find(o.id);
      if (!t) return l;
      return o.done ? place(l, { ...t, list: 'done', doneAt: now }, 0) : place(l, { ...t, list: 'inbox', doneAt: undefined }, 0);
    }
    case 'remove': return l.filter(t => t.id !== o.id);
    case 'sent': return l.map(t => (t.id === o.id ? { ...t, sentAt: now, sentTo: o.name } : t));
    case 'restore': {
      if (find(o.todo.id) || (o.todo.list === 'today' && !room(l))) return find(o.todo.id) ? l : place(l, { ...o.todo, list: 'inbox' }, 0);
      return place(l, o.todo, o.index);
    }
  }
}

/** What the drawer shows: today's 3, the inbox, and only what was done today. open = today + inbox (the button's number). */
export function todoView(l: Todo[], now: number) {
  const today = l.filter(t => t.list === 'today'), inbox = l.filter(t => t.list === 'inbox');
  const done = l.filter(t => t.list === 'done' && dayOf(t.doneAt ?? t.at) === dayOf(now));
  return { today, inbox, done, open: today.length + inbox.length };
}

const TAGS: Record<string, { list?: 'today' | 'inbox'; send?: true }> = {
  today: { list: 'today' }, now: { list: 'today' }, inbox: { list: 'inbox' }, next: { list: 'inbox' }, idea: { list: 'inbox' }, later: { list: 'inbox' }, claude: { send: true },
};

/** Quick capture: "#today", "#now", "#next", "#idea", "#claude" pick where it goes and are taken out of the text. */
export function parseCapture(raw: string): { text: string; list: 'today' | 'inbox'; send: boolean } {
  let list: 'today' | 'inbox' = 'inbox', send = false;
  const text = raw.replace(/(^|\s)#([a-z]+)\b/gi, (m, sp: string, tag: string) => {
    const t = TAGS[tag.toLowerCase()];
    if (!t) return m;
    if (t.list) list = t.list;
    if (t.send) send = true;
    return sp;
  }).replace(/\s+/g, ' ').trim();
  return { text, list, send };
}
