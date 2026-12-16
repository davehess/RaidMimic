'use client';

// Reads the player's live state from Raid Mimic's local agent. The ONLY network call in this file is the GET to
// bridgeUrl() below (127.0.0.1, the player's own PC). Nothing goes to wolfpack.quest or any other server.

import { useCallback, useEffect, useRef, useState } from 'react';
import { bridgeUrl, isBridgeReply, portOrder } from '@/lib/localBridge';

// The agent's port is not fixed (web/lib/localBridge.ts): look across Mimic's range, remember where it answered.
const PORT_KEY = 'wp-live-port';
const POLL_MS = 1000;
const ABORT_MS = 2500;
const SCAN_ABORT_MS = 1500;
const SCAN_EVERY_MS = 5000;

type BridgeReply = { port: number; status: number; json: Record<string, unknown> | null };

async function askPort(port: number, abortMs: number): Promise<BridgeReply> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), abortMs);
  try {
    const res = await fetch(bridgeUrl(port), { cache: 'no-store', mode: 'cors', signal: ctl.signal });
    const json = await res.json().catch(() => null);
    if (!isBridgeReply(res.status, json)) throw new Error('not the bridge');
    return { port, status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

type Num = number | null | undefined;
type Gauge = { cur?: Num; max?: Num; pct?: Num } | null | undefined;
export type Me = {
  ok?: boolean;
  character?: string | null;
  level?: Num;
  class?: string | null;
  hp?: Gauge;
  mana?: Gauge;
  no_mana?: boolean;
  end?: { pct?: Num } | null;
  target?: { name?: string; hp_pct?: Num; id?: Num } | null;
  pet?: { name?: string; hp_pct?: Num } | null;
  casting?: { spell?: string; pct?: Num; remaining_ms?: Num } | null;
  gems?: { slot?: Num; name?: string; recast_pct?: Num }[] | null;
  timers?: { name?: string; ready_in_ms?: Num; left_ms?: Num; recast_ms?: Num }[] | null;
  dps?: { fight?: { target?: string | null; dps?: Num; dmg?: Num; secs?: Num } | null; night?: { avg_dps?: Num } | null } | null;
  xp?: { pct?: Num } | null;
};
type Status =
  | { kind: 'wait' }
  | { kind: 'ok'; agent: string; me: Me }
  | { kind: 'denied'; allowUrl: string }
  | { kind: 'missing' };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clampPct = (v: unknown) => Math.max(0, Math.min(100, num(v) ?? 0));
const fmt = (v: number | null) => (v == null ? '–' : Math.round(v).toLocaleString('en-US'));
function fmtMs(ms: number | null) {
  if (ms == null) return '';
  const s = Math.ceil(ms / 1000);
  if (s <= 0) return 'ready';
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
}

function Bar({ pct, tone, label }: { pct: number | null; tone: string; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clampPct(pct))}
      className="h-3 w-full overflow-hidden rounded-full bg-raised">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${clampPct(pct)}%` }} />
    </div>
  );
}

function Stat({ label, g, tone }: { label: string; g: Gauge; tone: string }) {
  const cur = num(g?.cur), max = num(g?.max), pct = num(g?.pct) ?? (cur != null && max ? (cur / max) * 100 : null);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span className="text-text2">{label}</span>
        <span className="tabular-nums text-text">
          {cur != null && max != null ? `${fmt(cur)} / ${fmt(max)}` : ''}{pct != null ? ` ${Math.round(pct)}%` : ''}
        </span>
      </div>
      <Bar pct={pct} tone={tone} label={label} />
    </div>
  );
}

export function Hud({ me }: { me: Me }) {
  const target = me.target, cast = me.casting;
  const gems = Array.isArray(me.gems) ? me.gems : [];
  const timers = Array.isArray(me.timers) ? me.timers : [];
  const fightDps = num(me.dps?.fight?.dps);
  const castMs = num(cast?.remaining_ms);
  return (
    <div className="space-y-3 rounded-lg border border-border bg-panel p-4 text-text">
      <div className="flex items-baseline justify-between gap-2">
        <b className="text-lg text-[rgb(var(--wp-bone))]">{me.character}</b>
        <span className="text-sm text-text2">
          {num(me.level) != null ? <span className="tabular-nums">{num(me.level)} </span> : null}{me.class ?? ''}
        </span>
      </div>

      <Stat label="HP" g={me.hp} tone="bg-red" />
      {me.no_mana ? null : <Stat label="Mana" g={me.mana} tone="bg-blue" />}

      <div>
        <div className="mb-1 flex items-baseline justify-between text-sm">
          <span className="text-text2">Target</span>
          <span className="tabular-nums">{target?.name ? `${target.name} ${num(target.hp_pct) != null ? Math.round(num(target.hp_pct)!) + '%' : ''}` : 'none'}</span>
        </div>
        <Bar pct={num(target?.hp_pct)} tone="bg-orange" label="Target health" />
      </div>

      {cast?.spell ? (
        <div>
          <div className="mb-1 flex items-baseline justify-between text-sm">
            <span className="text-text2">Casting</span>
            <span className="tabular-nums">{cast.spell}{castMs != null ? ` · ${fmtMs(castMs)}` : ''}</span>
          </div>
          <Bar pct={num(cast.pct)} tone="bg-gold" label="Cast progress" />
        </div>
      ) : null}

      {gems.length > 0 ? (
        <div className="grid grid-cols-4 gap-1 sm:grid-cols-8" aria-label="Spell gems">
          {gems.map((g, i) => {
            const rc = num(g.recast_pct);
            return (
              <div key={g.slot ?? i} title={g.name} className="overflow-hidden rounded border border-border bg-raised">
                <div className="truncate px-1 pt-0.5 text-center text-xs leading-4 text-text2">{g.name}</div>
                <div className="h-1.5 bg-bg"><div className="h-full bg-gold" style={{ width: `${clampPct(rc)}%` }} /></div>
              </div>
            );
          })}
        </div>
      ) : null}

      {timers.length > 0 ? (
        <ul className="m-0 list-none space-y-0.5 p-0 text-sm">
          {timers.map((t, i) => (
            <li key={`${t.name}-${i}`} className="flex justify-between gap-2">
              <span className="truncate">{t.name}</span>
              <span className="tabular-nums text-text2">{fmtMs(num(t.ready_in_ms) ?? num(t.left_ms))}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {fightDps != null ? (
        <div className="flex justify-between text-sm">
          <span className="text-text2">Fight DPS</span>
          <span className="tabular-nums">{fmt(fightDps)}</span>
        </div>
      ) : null}
    </div>
  );
}

type PipWindow = Window & { documentPictureInPicture?: { requestWindow(o: { width: number; height: number }): Promise<Window> } };

export default function LiveFromPc() {
  const [status, setStatus] = useState<Status>({ kind: 'wait' });
  const [canPip, setCanPip] = useState(false);
  const [popped, setPopped] = useState(false);
  const [port, setPort] = useState<number | null>(null);
  const inFlight = useRef(false);
  const portRef = useRef<number | null>(null);
  const lastScan = useRef(0);
  const hudRef = useRef<HTMLDivElement>(null);
  const homeRef = useRef<HTMLDivElement>(null);

  const poll = useCallback(async () => {
    if (inFlight.current || document.visibilityState !== 'visible') return;
    inFlight.current = true;
    try {
      let r: BridgeReply | null = null;
      if (portRef.current != null) {
        r = await askPort(portRef.current, ABORT_MS).catch(() => null);
        if (!r) { portRef.current = null; setPort(null); }
      }
      if (!r) {
        // Look across the range at most every few seconds; the first port that answers like the bridge wins.
        if (Date.now() - lastScan.current < SCAN_EVERY_MS) { setStatus({ kind: 'missing' }); return; }
        lastScan.current = Date.now();
        let saved: number | null = null;
        try { saved = Number(localStorage.getItem(PORT_KEY)) || null; } catch { /* storage blocked */ }
        r = await Promise.any(portOrder(saved).map(p => askPort(p, SCAN_ABORT_MS))).catch(() => null);
        if (!r) { setStatus({ kind: 'missing' }); return; }
        portRef.current = r.port;
        setPort(r.port);
        try { localStorage.setItem(PORT_KEY, String(r.port)); } catch { /* not remembered */ }
      }
      const j = r.json ?? {};
      if (r.status === 403) {
        setStatus({ kind: 'denied', allowUrl: typeof j.allow_url === 'string' ? j.allow_url : `http://127.0.0.1:${r.port}/bridge` });
      } else {
        setStatus({ kind: 'ok', agent: String(j.agent ?? ''), me: (j.me ?? {}) as Me });
      }
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    setCanPip(!!(window as PipWindow).documentPictureInPicture);
    poll();
    const id = setInterval(poll, POLL_MS);
    const onVis = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [poll]);

  async function popOut() {
    const api = (window as PipWindow).documentPictureInPicture;
    const hud = hudRef.current;
    if (!api || !hud) return;
    try {
      const pip = await api.requestWindow({ width: 320, height: 260 });
      // The floating window has no styles of its own: copy ours so the same classes draw.
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          const css = Array.from(sheet.cssRules).map(r => r.cssText).join('\n');
          const style = pip.document.createElement('style');
          style.textContent = css;
          pip.document.head.appendChild(style);
        } catch {
          if (sheet.href) {
            const link = pip.document.createElement('link');
            link.rel = 'stylesheet';
            link.href = sheet.href;
            pip.document.head.appendChild(link);
          }
        }
      }
      pip.document.documentElement.className = document.documentElement.className;
      pip.document.body.className = 'bg-bg p-2 text-text';
      pip.document.body.appendChild(hud);
      setPopped(true);
      pip.addEventListener('pagehide', () => {
        homeRef.current?.appendChild(hud);
        setPopped(false);
      });
    } catch { /* the player closed the prompt or the browser refused: stay on the page */ }
  }

  const s = status;
  const me = s.kind === 'ok' ? s.me : null;
  const hasChar = !!(me && me.character);

  return (
    <section className="mt-6 space-y-4">
      <p role="status" className="text-sm">
        {s.kind === 'wait' && <span className="text-text2">Looking for Raid Mimic…</span>}
        {s.kind === 'ok' && hasChar && <span className="text-green">Connected{s.agent ? ` (agent ${s.agent})` : ''}</span>}
        {s.kind === 'ok' && !hasChar && <span className="text-gold">No character. Log a character in.</span>}
        {s.kind === 'denied' && <span className="text-gold">Not allowed yet</span>}
        {s.kind === 'missing' && <span className="text-red">Mimic not found</span>}
      </p>

      {s.kind === 'denied' && (
        <div className="rounded-lg border border-gold/50 bg-gold/10 p-4 text-sm leading-6">
          <b className="text-[rgb(var(--wp-bone))]">Allow this page</b>
          <p className="mt-1">
            Open <a href={s.allowUrl} target="_blank" rel="noopener noreferrer" className="text-blue no-underline hover:underline">Raid Mimic&apos;s allow page</a>,
            press Allow, then come back. This page keeps checking.
          </p>
        </div>
      )}

      {s.kind === 'missing' && (
        <div className="rounded-lg border border-border bg-panel p-4 text-sm leading-6">
          <b className="text-[rgb(var(--wp-bone))]">Start Raid Mimic (beta) on this PC</b>
          <p className="mt-1 text-text2">Chrome may ask to let this site reach devices on your local network: choose Allow.</p>
        </div>
      )}

      <div ref={homeRef}>
        <div ref={hudRef}>{hasChar && me ? <Hud me={me} /> : null}</div>
      </div>

      {canPip && hasChar && !popped ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={popOut}
            className="rounded-md border border-border bg-raised px-3 py-1.5 text-sm text-text hover:border-blue">
            Pop out
          </button>
          <span className="text-sm text-text2">
            Stays on top of a windowed EverQuest. Not transparent and not click-through: that is what Mimic&apos;s own overlays are for.
          </span>
        </div>
      ) : null}

      <div className="rounded-lg border border-border p-4 text-sm leading-6 text-text2">
        <b className="text-text">How it works</b>
        <p className="mt-1">
          This page talks only to Raid Mimic on your PC (127.0.0.1). Nothing about your character goes through our servers.
          To turn it off, open <span className="font-mono text-text">http://127.0.0.1:{port ?? 7779}/bridge</span> and press Turn off.
        </p>
      </div>
    </section>
  );
}
