import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AwayState, DashApi } from '../shared/types';

const on = <T>(channel: string, cb: (v: T) => void) => {
  const h = (_: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.removeListener(channel, h); };
};

const api: DashApi = {
  onSnapshot: cb => { const off = on('board', cb); ipcRenderer.send('board:ready'); return off; },
  act: a => ipcRenderer.invoke('act', a),
  onOpen: cb => on<string>('open', cb),
  alerts: { get: () => ipcRenderer.invoke('alerts:get'), set: l => ipcRenderer.invoke('alerts:set', l), test: () => ipcRenderer.invoke('alerts:test') },
  todo: {
    list: () => ipcRenderer.invoke('todo:list'), op: o => ipcRenderer.invoke('todo:op', o), onChange: cb => on('todo:changed', cb),
    onSend: cb => on('todo:send', cb), send: (text, id) => ipcRenderer.send('todo:send', text, id),
    closeCapture: () => ipcRenderer.send('capture:close'),
    notes: () => ipcRenderer.invoke('todo:notes'), setNotes: t => ipcRenderer.invoke('todo:notes:set', t), onNotes: cb => on<string>('todo:notes', cb), onCaptureShow: cb => on<void>('capture:show', () => cb()),
  },
  decisions: { answer: (id, a) => ipcRenderer.invoke('decisions:answer', id, a) },
  phone: { code: () => ipcRenderer.invoke('phone:code'), list: () => ipcRenderer.invoke('phone:list'), remove: id => ipcRenderer.invoke('phone:remove', id) },
  ui: () => ipcRenderer.invoke('ui'),
  // Asked once at start (the first send can land before the page listens), then kept current.
  onFit: cb => { void ipcRenderer.invoke('ui:fit').then(cb).catch(() => {}); return on<{ fit: number; small: boolean }>('ui:fit', cb); },
  term: {
    attach: (id, cols, rows, fresh) => ipcRenderer.invoke('term:attach', id, cols, rows, fresh),
    input: (id, d) => ipcRenderer.send('term:input', id, d),
    resize: (id, c, r) => ipcRenderer.send('term:resize', id, c, r),
    detach: id => ipcRenderer.send('term:detach', id),
    onData: (id, cb) => on<string>(`term:data:${id}`, cb),
  },
  install: { plan: () => ipcRenderer.invoke('install:plan'), apply: () => ipcRenderer.invoke('install:apply') },
  pathForFile: f => webUtils.getPathForFile(f),
  saveDrop: (data, type) => ipcRenderer.invoke('drop:save', data, type),
  pickFolder: () => ipcRenderer.invoke('pick:folder'),
  pickFile: () => ipcRenderer.invoke('pick:file'),
  conversation: id => ipcRenderer.invoke('conversation', id),
  countTasks: path => ipcRenderer.invoke('countTasks', path),
  shells: { list: () => ipcRenderer.invoke('shell:list'), add: () => ipcRenderer.invoke('shell:new'), close: name => ipcRenderer.invoke('shell:close', name) },
  account: { status: () => ipcRenderer.invoke('account:status'), login: () => ipcRenderer.invoke('account:login'), poll: () => ipcRenderer.invoke('account:poll'), cancel: () => ipcRenderer.invoke('account:cancel') },
  away: { state: () => ipcRenderer.invoke('away:state'), start: kind => ipcRenderer.invoke('away:start', kind), back: () => ipcRenderer.invoke('away:back'), onState: cb => on<AwayState | null>('away:state', cb) },
  darrow: {
    get: () => ipcRenderer.invoke('darrow:get'),
    setModel: m => ipcRenderer.invoke('darrow:model', m),
    setMuted: on => ipcRenderer.invoke('darrow:mute', on),
    ask: (q, speak) => ipcRenderer.invoke('darrow:ask', q, speak),
    explain: (id, kind) => ipcRenderer.invoke('darrow:explain', id, kind),
    onSay: cb => on<{ text: string; ms: number }>('darrow:say', cb),
    onHush: cb => on<void>('darrow:hush', () => cb()),
  },
};
contextBridge.exposeInMainWorld('dash', api);
