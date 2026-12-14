'use client';

// Reads the player's own EverQuest log from a folder they pick, in this browser only. Nothing is uploaded: there is no
// fetch and no socket in this file. The folder handle is kept in this browser's IndexedDB so the next visit can resume.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  initialState, parseLine, reduce, tick, fightNow, takenNow, characterFromLogName, growingLog,
  type LiveState,
} from '@/lib/eqLogLive';

const READ_MS = 1000;
const MAX_CHUNK = 2_000_000;   // a bigger jump than this (game paused, disk copy) is skipped, not parsed

type FileLike = { size: number; lastModified: number; slice(a: number, b: number): { text(): Promise<string> } };
type FileHandle = { kind: 'file'; name: string; getFile(): Promise<FileLike> };
type DirHandle = {
  kind: 'directory'; name: string;
  values(): AsyncIterable<FileHandle | { kind: 'directory'; name: string }>;
  queryPermission?(o: { mode: 'read' }): Promise<string>;
  requestPermission?(o: { mode: 'read' }): Promise<string>;
};
type LogFile = { name: string; character: string; handle: FileHandle; modified: number; size: number };
type PickerWindow = Window & { showDirectoryPicker?: (o?: { mode?: 'read' }) => Promise<DirHandle> };

// ── Remember the folder (IndexedDB, no dependency) ──────────────────────────────────────────────────────────────
const DB = 'wp-live', STORE = 'handles', KEY = 'eqlog-dir';
function idb<T>(run: (s: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode): Promise<T | undefined> {
  return new Promise(resolve => {
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
      open.onerror = () => resolve(undefined);
      open.onsuccess = () => {
        try {
          const req = run(open.result.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch { resolve(undefined); }
      };
    } catch { resolve(undefined); }
  });
}
const saveHandle = (h: DirHandle) => idb(s => s.put(h, KEY), 'readwrite');
const loadHandle = () => idb<DirHandle>(s => s.get(KEY), 'readonly');

async function listLogs(dir: DirHandle): Promise<LogFile[]> {
  const out: LogFile[] = [];
  for await (const e of dir.values()) {
    if (e.kind !== 'file') continue;
    const character = characterFromLogName(e.name);
    if (!character) continue;
    try {
      const file = await (e as FileHandle).getFile();
      out.push({ name: e.name, character, handle: e as FileHandle, modified: file.lastModified, size: file.size });
    } catch { /* unreadable: skip */ }
  }
  return out.sort((a, b) => b.modified - a.modified);
}

// Follow the log that grows (growingLog), unless the player picked one by hand.
const FOLLOW_MS = 4000;
const AUTO = '__auto';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export default function LogReader() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [dir, setDir] = useState<DirHandle | null>(null);
  const [needsResume, setNeedsResume] = useState(false);
  const [files, setFiles] = useState<LogFile[]>([]);
  const [picked, setPicked] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<LiveState>(initialState);
  const [now, setNow] = useState(() => Date.now());
  const pos = useRef(0);
  const carry = useRef('');
  const busy = useRef(false);
  const current = useRef<LogFile | null>(null);
  const sizes = useRef(new Map<string, number>());
  const [follow, setFollow] = useState(true);
  const followRef = useRef(true);

  const open = useCallback(async (d: DirHandle) => {
    setError(null);
    try {
      const list = await listLogs(d);
      sizes.current = new Map(list.map(f => [f.name, f.size]));
      setFiles(list);
      if (list.length === 0) { setPicked(''); current.current = null; setError('No EverQuest logs in that folder.'); return; }
      await start(list[0]);
      setPicked(list[0].name);
    } catch { setError("Couldn't read that folder."); }
  }, []);

  // Begin at the END of the file: history is not parsed.
  async function start(f: LogFile) {
    const file = await f.handle.getFile();
    current.current = f;
    pos.current = file.size;
    carry.current = '';
    setLive(initialState());
  }

  useEffect(() => {
    const ok = typeof (window as PickerWindow).showDirectoryPicker === 'function';
    setSupported(ok);
    if (!ok) return;
    (async () => {
      const h = await loadHandle();
      if (!h) return;
      setDir(h);
      try {
        const p = h.queryPermission ? await h.queryPermission({ mode: 'read' }) : 'prompt';
        if (p === 'granted') await open(h); else setNeedsResume(true);
      } catch { setNeedsResume(true); }
    })();
  }, [open]);

  async function choose() {
    try {
      const h = await (window as PickerWindow).showDirectoryPicker!({ mode: 'read' });
      await saveHandle(h);
      setDir(h);
      setNeedsResume(false);
      await open(h);
    } catch { /* the player closed the picker */ }
  }

  // requestPermission has to run inside the click.
  async function resume() {
    if (!dir) return;
    try {
      const p = dir.requestPermission ? await dir.requestPermission({ mode: 'read' }) : 'denied';
      if (p === 'granted') { setNeedsResume(false); await open(dir); }
    } catch { setError("Couldn't get access to that folder."); }
  }

  useEffect(() => {
    if (!dir || needsResume || !current.current) return;
    const id = setInterval(async () => {
      if (document.visibilityState !== 'visible' || busy.current || !current.current) return;
      busy.current = true;
      try {
        const file = await current.current.handle.getFile();
        const size = file.size;
        const t = Date.now();
        if (size < pos.current) { pos.current = size; carry.current = ''; }
        else if (size > pos.current) {
          if (size - pos.current > MAX_CHUNK) { pos.current = size; carry.current = ''; }
          else {
            const text = await file.slice(pos.current, size).text();
            pos.current = size;
            const lines = (carry.current + text).split('\n');
            carry.current = lines.pop() ?? '';
            setLive(prev => {
              let s = prev;
              for (const line of lines) { const ev = parseLine(line); if (ev) s = reduce(s, ev, t); }
              return s;
            });
          }
        }
        setLive(prev => tick(prev, t));
        setNow(t);
      } catch { setError("Can't read the log. Pick the folder again."); }
      finally { busy.current = false; }
    }, READ_MS);
    return () => clearInterval(id);
  }, [dir, needsResume, picked]);

  // Every few seconds: which log grew? While following, switch to it (a new character's log appears here too).
  useEffect(() => {
    if (!dir || needsResume) return;
    const id = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      let list: LogFile[];
      try { list = await listLogs(dir); } catch { return; }
      const grew = growingLog(list, sizes.current);
      sizes.current = new Map(list.map(f => [f.name, f.size]));
      setFiles(prev => (prev.map(f => f.name).join('|') === list.map(f => f.name).join('|') ? prev : list));
      if (!followRef.current || !grew || grew === current.current?.name) return;
      const f = list.find(x => x.name === grew);
      if (!f) return;
      try { await start(f); setPicked(f.name); } catch { /* keep the current log */ }
    }, FOLLOW_MS);
    return () => clearInterval(id);
  }, [dir, needsResume]);

  async function switchTo(name: string) {
    const auto = name === AUTO;
    followRef.current = auto;
    setFollow(auto);
    if (auto) return;
    const f = files.find(x => x.name === name);
    if (!f) return;
    try { await start(f); setPicked(name); } catch { setError("Can't read that log."); }
  }

  if (supported === null) return <section className="mt-6" />;
  if (!supported) {
    return <p className="mt-6 text-sm text-text2">Your browser can&apos;t read folders. Use Chrome or Edge on a computer.</p>;
  }

  const fight = fightNow(live, now);
  const taken = takenNow(live, now);
  const reading = !!dir && !needsResume && !!current.current;
  const who = files.find(f => f.name === picked)?.character;

  return (
    <section className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {!reading && !needsResume ? (
          <button type="button" onClick={choose} className="rounded-md border border-border bg-raised px-3 py-1.5 text-sm text-text hover:border-blue">
            Read my EQ log folder
          </button>
        ) : null}
        {needsResume ? (
          <button type="button" onClick={resume} className="rounded-md border border-border bg-raised px-3 py-1.5 text-sm text-text hover:border-blue">
            Resume reading
          </button>
        ) : null}
        {reading ? (
          <button type="button" onClick={choose} className="rounded-md border border-border px-3 py-1.5 text-sm text-text2 hover:border-blue">
            Other folder
          </button>
        ) : null}
        {files.length > 1 ? (
          <select aria-label="Character" value={follow ? AUTO : picked} onChange={e => switchTo(e.target.value)}
            className="rounded-md border border-border bg-raised px-2 py-1.5 text-sm text-text">
            <option value={AUTO}>Auto: the one you&apos;re playing</option>
            {files.map(f => <option key={f.name} value={f.name}>{f.character}</option>)}
          </select>
        ) : null}
      </div>

      {error ? <p role="status" className="text-sm text-red">{error}</p> : null}

      {reading ? (
        <div className="space-y-3 rounded-lg border border-border bg-panel p-4 text-text">
          <div className="flex items-baseline justify-between gap-2">
            <b className="text-lg text-[rgb(var(--wp-bone))]">{who}</b>
            <span className="truncate text-sm text-text2">{live.zone ?? ''}</span>
          </div>

          <div className="flex justify-between gap-2 text-sm">
            <span className="text-text2">Target</span>
            <span className="truncate">{live.target ?? 'none'}</span>
          </div>

          <div className="flex justify-between text-sm">
            <span className="text-text2">Fight DPS</span>
            <span className="tabular-nums">{fight ? `${fmt(fight.dps)} · ${fmt(fight.dmg)} damage in ${fight.secs}s` : '–'}</span>
          </div>

          {live.fights.length > 0 ? (
            <ul className="m-0 list-none space-y-0.5 p-0 text-sm" aria-label="Last fights">
              {live.fights.map((f, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="truncate">{f.target}</span>
                  <span className="tabular-nums text-text2">{fmt(f.dps)} dps · {fmt(f.dmg)} · {f.secs}s</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex justify-between gap-2 text-sm">
            <span className="text-text2">Taken, 10s</span>
            <span className="truncate tabular-nums">
              {fmt(taken.total)}{taken.top.length ? ` · ${taken.top.map(t => `${t.name} ${fmt(t.amt)}`).join(', ')}` : ''}
            </span>
          </div>

          <div className="flex justify-between gap-2 text-sm">
            <span className="text-text2">Last cast</span>
            <span className="truncate">{live.cast?.spell ?? '–'}</span>
          </div>

          <div className="flex justify-between text-sm">
            <span className="text-text2">Kills · deaths</span>
            <span className="tabular-nums">{live.kills} · {live.deaths}</span>
          </div>

          {live.callouts.length > 0 ? (
            <ul className="m-0 list-none space-y-0.5 p-0 text-sm" aria-label="Raid callouts">
              {live.callouts.map((c, i) => (
                <li key={i} className="flex gap-2"><b className="shrink-0 font-medium">{c.name}</b><span className="truncate text-text2">{c.text}</span></li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <p className="text-sm text-text2">Read in this browser. Nothing is uploaded.</p>
    </section>
  );
}
