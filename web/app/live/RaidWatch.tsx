'use client';

// Watches a shared raid through the Raid Mimic relay. Everything the relay sends is untrusted text: it is only ever
// rendered as React text (no raw HTML anywhere in this file) and numbers are checked before they are shown.

import { useCallback, useEffect, useRef, useState } from 'react';
import { RELAY_URL, normalizeCode, errorText, codeFromClose, FATAL_CODES } from '@/lib/raidRelay';
import { readCc, type Cc } from '@/lib/raidCommand';
import CommandView from './CommandView';

const BACKOFF_START_MS = 2000;
const BACKOFF_MAX_MS = 30000;

type Player = { name: string; dmg: number; heal: number; took: number; threat: number };
type Timer = { spell: string; target: string; caster: string; endsAt: number };
type View = {
  members: number; viewers: number; stale: boolean;
  players: Player[]; roster: { name: string; hp: number }[];
  fires: { text: string; at: number }[]; timers: Timer[];
  target: string | null; casting: string | null;
  cc: Cc | null;
};

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown, max = 120): string => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 200) : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

function readView(j: Record<string, unknown>): View {
  return {
    members: num(j.members), viewers: num(j.viewers), stale: j.stale === true,
    players: arr(j.players).map(p => { const r = rec(p); return { name: str(r.name, 24), dmg: num(r.dmg), heal: num(r.heal), took: num(r.took), threat: num(r.threat) }; })
      .sort((a, b) => b.dmg - a.dmg),
    roster: arr(j.roster).map(p => { const r = rec(p); return { name: str(r.name, 24), hp: Math.max(0, Math.min(100, num(r.hp))) }; }),
    fires: arr(j.fires).map(f => { const r = rec(f); return { text: str(r.text), at: num(r.at) }; }).sort((a, b) => b.at - a.at),
    timers: arr(j.timers).map(t => { const r = rec(t); return { spell: str(r.spell, 60), target: str(r.target, 64), caster: str(r.caster, 24), endsAt: num(r.endsAt) }; }),
    target: str(j.target, 120) || null,
    casting: str(j.casting, 120) || null,
    cc: readCc(j.cc),
  };
}

function left(ms: number) {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
}

export default function RaidWatch() {
  const [input, setInput] = useState('');
  const [phase, setPhase] = useState<'idle' | 'connecting' | 'live' | 'retry'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [variant, setVariant] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const stopped = useRef(true);
  const backoff = useRef(BACKOFF_START_MS);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connect = useCallback((code: string) => {
    if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
    setPhase(p => (p === 'live' ? p : 'connecting'));
    let fatal: string | null = null;
    let ws: WebSocket;
    try { ws = new WebSocket(RELAY_URL); } catch { setError(errorText('')); setPhase('idle'); return; }
    wsRef.current = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', viewer: true, party: code }));
    ws.onmessage = (e) => {
      let j: Record<string, unknown>;
      try { j = rec(JSON.parse(String(e.data))); } catch { return; }
      if (j.type === 'welcome') { backoff.current = BACKOFF_START_MS; setError(null); setPhase('live'); }
      else if (j.type === 'view') { setView(readView(j)); setPhase('live'); }
      else if (j.type === 'error') {
        const c = str(j.code, 40);
        setError(errorText(c));
        if (FATAL_CODES.includes(c)) fatal = c;
      }
    };
    ws.onclose = (e) => {
      // A socket that stop() or a newer Watch already let go of never reconnects (the Flame trial, 2026-12-16: pressing
      // Watch while watching left the old socket reconnecting forever, out of reach of Stop and holding a viewer slot).
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      const c = codeFromClose(e.code);
      if (c) { setError(errorText(c)); if (FATAL_CODES.includes(c)) fatal = c; }
      if (stopped.current || fatal) { stopped.current = true; setPhase('idle'); return; }
      setError(prev => prev ?? errorText(''));
      setPhase('retry');
      const wait = backoff.current;
      backoff.current = Math.min(BACKOFF_MAX_MS, backoff.current * 2);
      retryTimer.current = setTimeout(() => { if (!stopped.current) connect(code); }, wait);
    };
    ws.onerror = () => { /* onclose follows and handles it */ };
  }, []);

  const watch = useCallback((raw: string) => {
    const code = normalizeCode(raw);
    if (!code) { setError('Codes are 6 letters and numbers.'); return; }
    stop();
    stopped.current = false;
    backoff.current = BACKOFF_START_MS;
    setError(null);
    setView(null);
    setInput(code);
    try { history.replaceState(null, '', `?party=${code}${new URLSearchParams(window.location.search).get('v') === 'cc' ? '&v=cc' : ''}`); } catch { /* not worth failing for */ }
    connect(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connect]);

  function stop() {
    stopped.current = true;
    if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) { try { ws.close(1000, 'bye'); } catch { /* already closed */ } }
    setPhase('idle');
  }

  // The Raid / Command Center switch. The pick rides the URL (?v=cc) so a shared link opens the same view.
  function pickMode(cc: boolean) {
    setVariant(cc ? 'cc' : null);
    try {
      const q = new URLSearchParams(window.location.search);
      if (cc) q.set('v', 'cc'); else q.delete('v');
      const s = q.toString();
      history.replaceState(null, '', s ? `?${s}` : window.location.pathname);
    } catch { /* not worth failing for */ }
  }

  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      setVariant(q.get('v'));
      const p = q.get('party');
      if (p && normalizeCode(p)) watch(p);
    } catch { /* no URL, no auto-watch */ }
    return () => { stopped.current = true; if (retryTimer.current) clearTimeout(retryTimer.current); wsRef.current?.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== 'live') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);

  const active = phase !== 'idle';
  const cols = view ? (['dmg', 'heal', 'took', 'threat'] as const).filter(k => view.players.some(p => p[k] > 0)) : [];
  const colLabel = { dmg: 'Damage', heal: 'Heal', took: 'Taken', threat: 'Threat' } as const;
  const timers = view ? view.timers.filter(t => t.endsAt > now) : [];

  return (
    <section className="mt-6 space-y-4">
      <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); watch(input); }}>
        <label htmlFor="party-code" className="text-sm text-text2">Party code</label>
        <input id="party-code" value={input} onChange={e => setInput(e.target.value.toUpperCase().slice(0, 6))}
          inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={6}
          className="w-28 rounded-md border border-border bg-raised px-3 py-1.5 font-mono text-sm uppercase tracking-widest text-text" />
        <button type="submit" className="rounded-md border border-border bg-raised px-3 py-1.5 text-sm text-text hover:border-blue">Watch</button>
        {active ? (
          <button type="button" onClick={stop} className="rounded-md border border-border px-3 py-1.5 text-sm text-text2 hover:border-blue">Stop</button>
        ) : null}
      </form>

      <p role="status" className="text-sm">
        {phase === 'connecting' && <span className="text-text2">Connecting…</span>}
        {phase === 'retry' && <span className="text-gold">Reconnecting…</span>}
        {phase === 'live' && view && !view.stale && <span className="text-green">Live</span>}
        {phase === 'live' && view && view.stale && <span className="text-gold">No fresh data</span>}
        {phase === 'live' && !view && <span className="text-text2">Waiting for the party…</span>}
        {error ? <span className="ml-2 text-red">{error}</span> : null}
      </p>

      {view ? (
        <div role="group" aria-label="View" className="flex flex-wrap gap-2">
          {([['Raid', false], ['Command Center', true]] as const).map(([label, cc]) => {
            const on = (variant === 'cc') === cc;
            return (
              <button key={label} type="button" aria-pressed={on} onClick={() => pickMode(cc)}
                className={`rounded-md border px-3 py-1.5 text-sm ${on ? 'border-accent bg-raised text-text' : 'border-border text-text2 hover:border-blue'}`}>{label}</button>
            );
          })}
        </div>
      ) : null}

      {view && variant === 'cc' ? <CommandView view={view} now={now} /> : null}

      {view && variant !== 'cc' ? (
        <div className="space-y-4 rounded-lg border border-border bg-panel p-4 text-text">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span><b className="tabular-nums text-[rgb(var(--wp-bone))]">{view.members}</b> <span className="text-text2">in party</span></span>
            <span className="tabular-nums text-text2">{view.viewers} watching</span>
          </div>

          <div className="text-sm">
            <div className="flex justify-between gap-2"><span className="text-text2">Target</span><span className="truncate">{view.target ?? 'none'}</span></div>
            {view.casting ? <div className="mt-1 flex justify-between gap-2"><span className="text-text2">Casting</span><span className="truncate">{view.casting}</span></div> : null}
          </div>

          {view.players.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-text2">
                  <tr><th className="py-1 pr-3 font-normal">Player</th>{cols.map(k => <th key={k} className="py-1 pl-3 text-right font-normal">{colLabel[k]}</th>)}</tr>
                </thead>
                <tbody>
                  {view.players.map(p => (
                    <tr key={p.name} className="border-t border-border">
                      <td className="py-1 pr-3">{p.name}</td>
                      {cols.map(k => <td key={k} className="py-1 pl-3 text-right tabular-nums">{fmt(p[k])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {view.roster.length > 0 ? (
            <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0 text-sm sm:grid-cols-2" aria-label="Health">
              {view.roster.map(r => (
                <li key={r.name} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 truncate">{r.name}</span>
                  <div role="progressbar" aria-label={`${r.name} health`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r.hp)}
                    className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
                    <div className="h-full rounded-full bg-red" style={{ width: `${r.hp}%` }} />
                  </div>
                  <span className="w-10 text-right tabular-nums text-text2">{Math.round(r.hp)}%</span>
                </li>
              ))}
            </ul>
          ) : null}

          {timers.length > 0 ? (
            <ul className="m-0 list-none space-y-0.5 p-0 text-sm" aria-label="Timers">
              {timers.map((t, i) => (
                <li key={`${t.spell}-${t.target}-${i}`} className="flex justify-between gap-2">
                  <span className="truncate">{t.spell}<span className="text-text2"> · {t.target}</span></span>
                  <span className="tabular-nums text-text2">{left(t.endsAt - now)}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {view.fires.length > 0 ? (
            <ul className="m-0 list-none space-y-0.5 p-0 text-sm" aria-label="Callouts">
              {view.fires.map((f, i) => (
                <li key={`${f.at}-${i}`} className="flex justify-between gap-2">
                  <span className="truncate">{f.text}</span>
                  <span className="tabular-nums text-text2">{f.at ? `${Math.max(0, Math.round((now - f.at) / 1000))}s` : ''}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
