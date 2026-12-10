import { useLayoutEffect, useState } from 'preact/hooks';
import type { ModelChoice, NewSessionRequest, SessionKind } from '../../shared/types';

const KINDS: [SessionKind, string][] = [
  ['Plain', 'just Claude Code'], ['Review', 'reads and reports, changes nothing'], ['Investigate', 'finds the cause, explains before fixing'],
  ['Pick up a handoff', 'carries on from a handoff file'], ['Planning', 'asks you questions, then writes a spec'], ['Build from a plan', 'follows the plan’s tasks'],
  ['Fix tests', 'fixes the failing tests only'], ['Overseer + workers', 'a lead hands work to N workers'],
];
/** Button words where they differ from the kind's saved name (owner 10 Dec: Planning reads "Interview me"; saved setups keep 'Planning'). */
const LABEL: Partial<Record<SessionKind, string>> = { Planning: 'Interview me' };
const MODELS: [ModelChoice | null, string][] = [[null, 'Default'], ['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet']];
const base = (p: string) => p.split('/').filter(Boolean).pop() ?? p;

export interface NewSessionProps {
  recentDirs: string[]; setups: string[]; /** Open teams a new session can join. */ teams?: string[];
  countTasks: (path: string) => Promise<{ done: number; total: number } | null>;
  pickFile: () => Promise<string | null>; pickFolder: () => Promise<string | null>;
  /** Filled in from a to-do (owner 10 Dec). */ initialPrompt?: string;
  onStart: (r: NewSessionRequest) => void; onStartSetup: (name: string) => void; onSaveSetup: (name: string) => void; onClose: () => void;
  /** Opens To do and Notes beside this dialog (owner 10 Dec), without closing it. */ onNotes?: () => void;
}

export function NewSession(p: NewSessionProps) {
  const [prompt, setPrompt] = useState(p.initialPrompt ?? '');
  const [dirs, setDirs] = useState(p.recentDirs);
  const [cwd, setCwd] = useState(p.recentDirs[0] ?? '');
  const [kind, setKind] = useState<SessionKind>('Plain');
  const [name, setName] = useState('');
  const [plan, setPlan] = useState<string | null>(null);
  const [tasks, setTasks] = useState<number | null>(null);
  const [workers, setWorkers] = useState(3);
  const [saveName, setSaveName] = useState('');
  const [handoff, setHandoff] = useState<string | null>(null);
  const [explainFirst, setExplainFirst] = useState(false);
  const [model, setModel] = useState<ModelChoice | null>(null);
  const [worktree, setWorktree] = useState(false);
  const [team, setTeam] = useState<string | null>(null);
  const teams = p.teams ?? [];

  const req = (): NewSessionRequest => ({
    prompt, cwd, kind, name: name.trim(),
    ...(kind === 'Build from a plan' && plan ? { planPath: plan } : {}), ...(kind === 'Overseer + workers' ? { workers } : {}),
    ...(kind === 'Pick up a handoff' && handoff ? { handoffPath: handoff } : {}),
    ...(explainFirst ? { explainFirst } : {}), ...(model ? { model } : {}), ...(worktree ? { worktree } : {}),
    ...(team && kind !== 'Overseer + workers' ? { group: team } : {}),
  });
  const ready = !!cwd && (kind !== 'Build from a plan' || !!plan) && (kind !== 'Pick up a handoff' || !!handoff);
  const start = () => { if (ready) p.onStart(req()); };

  useLayoutEffect(() => { // layout: the handler sees the latest state right after each change
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); p.onClose(); }
      else if (e.key === 'Enter' && (e.target as HTMLElement)?.classList?.contains('setup-name')) { e.preventDefault(); if (saveName.trim()) p.onSaveSetup(saveName.trim()); }
      else if (e.key === 'Enter' && (e.metaKey || (e.target as HTMLElement)?.tagName !== 'TEXTAREA')) { e.preventDefault(); start(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const choosePlan = async () => {
    const f = await p.pickFile();
    if (!f) return;
    setPlan(f);
    setTasks((await p.countTasks(f))?.total ?? null);
  };
  const chooseHandoff = async () => { const f = await p.pickFile(); if (f) setHandoff(f); };
  const chooseFolder = async () => {
    const d = await p.pickFolder();
    if (d) { setDirs(x => (x.includes(d) ? x : [d, ...x])); setCwd(d); }
  };

  return (
    <div class="modal-bg" onClick={p.onClose}>
      <div class="dlg" onClick={e => e.stopPropagation()}>
        <div class="f">
          <div class="nshd"><h2>New session</h2>{p.onNotes && <button class="key" onClick={p.onNotes}>Notes</button>}</div>
          <div><div class="lbl">What should it do?</div>
            <textarea autoFocus placeholder="What should it do? (optional)" value={prompt} onInput={e => setPrompt((e.target as HTMLTextAreaElement).value)} /></div>
          <div><div class="lbl">Project</div><div class="opts">
            {dirs.map(d => <button class={d === cwd ? 'on' : ''} title={d} onClick={() => setCwd(d)}>{base(d)}</button>)}
            <button onClick={chooseFolder}>+ folder…</button>
          </div></div>
          <div><div class="lbl">Kind</div><div class="opts kinds">
            {KINDS.map(([k, hint]) => <button class={k === kind ? 'on' : ''} onClick={() => setKind(k)}>{LABEL[k] ?? k}<small>{hint}</small></button>)}
          </div></div>
          {kind === 'Build from a plan' && (
            <div><div class="lbl">Plan to follow</div><div class="plan">
              <span class="m">{plan ?? 'none chosen'}</span>
              {tasks != null && <><span class="dim2">·</span><span>{tasks} tasks found</span><span class="dim2">becomes its progress bar</span></>}
              <span style={{ flex: 1 }} /><button class="key" onClick={choosePlan}>Choose plan…</button>
            </div></div>
          )}
          {kind === 'Pick up a handoff' && (
            <div><div class="lbl">Handoff to pick up</div><div class="plan">
              <span class="m">{handoff ?? 'none chosen'}</span>
              <span style={{ flex: 1 }} /><button class="key" onClick={chooseHandoff}>Choose handoff…</button>
            </div></div>
          )}
          {kind === 'Overseer + workers' && (
            <div><div class="lbl">Workers</div><input class="inp" type="number" min={1} max={12} value={workers} style={{ width: '90px' }} onInput={e => setWorkers(Number((e.target as HTMLInputElement).value) || 1)} /></div>
          )}
          <div><div class="lbl">Options</div><div class="opts">
            <button class={explainFirst ? 'on' : ''} aria-pressed={explainFirst} onClick={() => setExplainFirst(x => !x)}>Explain first<small>says its plan, waits for “go”</small></button>
            <button class={worktree ? 'on' : ''} aria-pressed={worktree} onClick={() => setWorktree(x => !x)}>New worktree<small>its own branch and folder</small></button>
          </div></div>
          <div class="nsrow">
            <div><div class="lbl">Model</div><div class="opts">
              {MODELS.map(([m, label]) => <button class={m === model ? 'on' : ''} onClick={() => setModel(m)}>{label}</button>)}
            </div></div>
            {teams.length > 0 && kind !== 'Overseer + workers' && (
              <div><div class="lbl">Join a team</div><div class="opts">
                <button class={team === null ? 'on' : ''} onClick={() => setTeam(null)}>None</button>
                {teams.map(t => <button class={t === team ? 'on' : ''} onClick={() => setTeam(t)}>{t}</button>)}
              </div></div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}><div class="lbl">Name</div><input class="inp" placeholder="Optional: Claude names it from the message" value={name} onInput={e => setName((e.target as HTMLInputElement).value)} /></div>
            <button class="key" onClick={p.onClose}><kbd>esc</kbd>Cancel</button>
            <button class="key darrow" disabled={!ready} onClick={start}><kbd>↵</kbd>Start session</button>
          </div>
        </div>
        <div class="sv">
          <div class="lbl">Saved setups</div>
          {p.setups.length === 0 && <p class="dim2">None yet.</p>}
          {p.setups.map(s => <div class="su" onClick={() => p.onStartSetup(s)}><b>{s}</b></div>)}
          <span style={{ flex: 1 }} />
          <input class="inp setup-name" placeholder="Setup name" value={saveName} onInput={e => setSaveName((e.target as HTMLInputElement).value)} />
          <button class="key" disabled={!saveName.trim()} onClick={() => p.onSaveSetup(saveName.trim())}>Save current layout as a setup</button>
        </div>
      </div>
    </div>
  );
}
