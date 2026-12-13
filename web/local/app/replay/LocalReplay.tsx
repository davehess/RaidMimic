'use client';

// My replay, built on this PC. The website's own replay board (web/app/spectator/replay/ReplayBoard.tsx) in BOUNDED
// mode, with every route pointed at the agent on the same origin: the nights and the 15-minute windows come from the
// recorder Mimic keeps for the raids you were in (GET /api/local/track/*), the boss kills from the agent's own fight
// records, the map lines from the Brewall files this PC already reads for the Mimic map. Nothing is uploaded.
//
// What this has and the website does not: raiders as FIGURES in 3D (the guild lead, 2026-11-27: "see about including
// it in raid-replays instead of dots", then "go, option A"). Each raider whose race this PC knows is drawn as that
// EverQuest race and gender, from models Mimic's Models window built out of the player's own EQ folder; a raider whose
// gender is unknown is drawn male and flagged in the hover tag; anyone else stays a dot. The agent serves the looks
// (GET /api/local/track/looks) and the models (/api/local/track/model/...). The website keeps its spheres: client art is
// never hosted (DECISIONS §220), and only this page passes the board a figure source.
//
// What the website has and this does not: the zone walls and floors in 3D and the parchment's floor wash (both need a
// zone mesh the agent does not hold: the 3D view says so and shows the raiders on their own), and Live (bounded mode
// never offers it). The raid timeline strip rides on the board's `timeline` prop, fed from the same boss list and the
// playhead, exactly as /spectator/replay does it.
import { useCallback, useEffect, useMemo, useState } from 'react';
import ReplayBoard, { type BoundedReplay } from '@/app/spectator/replay/ReplayBoard';
import type { FigureSource } from '@/app/spectator/replay/Figures3D';
import { zoneModelUrl } from '@/lib/zoneModel';
import {
  MINUTE_MS, defaultSessionIndex, sessionLabel, summarizeNights,
  type NightMinute, type NightSummary, type ReplaySession,
} from '@/lib/raidReplay';

const API = '/api/local/track';

/** The routes the board reads. `baseMs` is the window's first minute, so the board's 15-minute windows line up. */
function localUrls(): BoundedReplay['urls'] {
  return {
    window: (night, fromIso, toIso) => `${API}?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&night=${encodeURIComponent(night)}`,
    bosses: night => `${API}/bosses?night=${encodeURIComponent(night)}`,
    map: zone => `${API}/map?zone=${encodeURIComponent(zone)}`,
    mesh: (zone, floors) => `${API}/mesh?zone=${encodeURIComponent(zone)}${floors ? `&floors=${floors}` : ''}`,   // the agent packs the EQEmu mesh it caches for the radar; 404 = none for the zone
    zoneModel: (zone, probe) => zoneModelUrl(zone) + (probe ? '&probe=1' : ''),   // the zone Mimic converted from this PC's EverQuest folder; 404 = not converted
  };
}

/** GET /api/local/track/looks: the look picked in the Models window, the models built for it, and who looks like what. */
type LookAp = { mat?: number[] | null; tint?: number[] | null; prim_it?: number; sec_it?: number };
type Looks = { set: 'old' | 'new'; built: string[]; looks: Record<string, [number, 0 | 1 | null, LookAp?]> };

/** The board's figure source, or null when this PC has built no models yet (the raiders stay dots). */
export function figureSource(j: Looks | null): FigureSource | null {
  if (!j || !Array.isArray(j.built) || !j.built.length) return null;
  const built = new Set(j.built);
  const set = j.set === 'new' ? 'new' : 'old';
  const looks = j.looks || {};
  return {
    set,
    look: n => {
      const v = looks[n];
      if (!v) return null;
      const ap = v[2];   // armour dye, only for a raider whose Zeal sent it (/pipeverbose); no data, no tint
      return {
        race: v[0], female: v[1] === 1 ? true : v[1] === 0 ? false : null,
        ...(ap ? { mat: ap.mat ?? undefined, tint: ap.tint ?? undefined, prim_it: ap.prim_it, sec_it: ap.sec_it } : {}),
      };
    },
    url: (race, female) => {
      const k = `${race}${female ? 'f' : 'm'}`;
      return built.has(k) ? `${API}/model/${set}/${k}.glb` : null;
    },
  };
}

type MimicBridge = { openModels?: () => Promise<unknown> };

/** One session played as if it were the whole night: its first and last minute, spans and zone visits. */
function sessionNight(n: NightSummary, s: ReplaySession): NightSummary {
  return {
    ...n,
    first: new Date(s.from).toISOString(),
    last: new Date(s.to - MINUTE_MS).toISOString(),
    minutes: s.minutes,
    zones: s.zones,
    runs: s.runs,
    spans: s.spans,
    sessions: [],   // bounded mode plays the window as it is
  };
}

/** A minute the recorder made under a raid code (the agent adds `raid_code` to that minute's row). */
type CodedMinute = NightMinute & { raid_code?: string };

const etDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
const select = 'rounded border border-border bg-panel px-2 py-1.5 text-xs text-text';

export default function LocalReplay() {
  const [nights, setNights] = useState<NightSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [nightKey, setNightKey] = useState<string | null>(null);
  const [sessionFrom, setSessionFrom] = useState<number | null>(null);
  const [seekReq, setSeekReq] = useState<{ t: number; n: number } | null>(null);
  const [coded, setCoded] = useState<{ at: number; code: string }[]>([]);

  // Who looks like what. Read with the nights, so a /who or a "Build all" since the page opened shows on Reload or tab-back.
  const [looks, setLooks] = useState<Looks | null>(null);
  const [looksRead, setLooksRead] = useState(false);
  const loadLooks = useCallback(() => {
    fetch(`${API}/looks`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((j: Looks | null) => setLooks(j && Array.isArray(j.built) ? j : null))
      .catch(() => setLooks(null))
      .finally(() => setLooksRead(true));
  }, []);

  const load = useCallback(() => {
    loadLooks();
    fetch(`${API}/nights`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`the agent answered ${r.status}`))))
      .then((j: { rows?: CodedMinute[] }) => {
        const rows = Array.isArray(j.rows) ? j.rows : [];
        setNights(summarizeNights(rows));
        setCoded(rows.filter(r => r.raid_code).map(r => ({ at: Date.parse(r.minute_at), code: String(r.raid_code) })));
        setErr(null);
      })
      .catch((e: Error) => setErr(e.message || 'could not reach the agent'));
  }, [loadLooks]);
  // Once on open, and again when the window regains focus: a raid you just finished is in the list on tab-back.
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  // "Watch in replay" on a death (HowIDied) asks for a time: `?at=<epoch ms>` in the address, or the event while the page is open.
  const [wantAt, setWantAt] = useState<number | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const read = () => { const v = Number(new URLSearchParams(window.location.search).get('at')); if (Number.isFinite(v) && v > 0) setWantAt(v); };
    const onEvt = (e: Event) => { const v = Number((e as CustomEvent).detail); if (Number.isFinite(v) && v > 0) setWantAt(v); };
    read();
    window.addEventListener('wp-replay-at', onEvt);
    return () => window.removeEventListener('wp-replay-at', onEvt);
  }, []);
  // Once the nights are in, open the session that holds that time and move the playhead there (one request, then forgotten).
  useEffect(() => {
    if (wantAt == null || !nights) return;
    const hit = nights.flatMap(n => n.sessions.map(s => ({ n, s }))).find(({ s }) => wantAt >= s.from && wantAt < s.to);
    if (hit) { setMissing(false); setNightKey(hit.n.night_key); setSessionFrom(hit.s.from); setSeekReq(r => ({ t: wantAt, n: (r?.n ?? 0) + 1 })); }
    else setMissing(true);
    setWantAt(null);
  }, [wantAt, nights]);

  const night = useMemo(() => nights?.find(n => n.night_key === nightKey) ?? nights?.[0] ?? null, [nights, nightKey]);
  const session = useMemo(() => {
    if (!night) return null;
    return night.sessions.find(s => s.from === sessionFrom) ?? night.sessions[defaultSessionIndex(night.sessions)] ?? null;
  }, [night, sessionFrom]);
  // The raid codes that recorded minutes in [from, to): shown beside the night and the session so a code raid is told apart.
  const codesIn = useCallback((from: number, to: number) => [...new Set(coded.filter(c => c.at >= from && c.at < to).map(c => c.code))], [coded]);
  const nightCodes = night ? codesIn(Date.parse(night.first), Date.parse(night.last) + MINUTE_MS) : [];
  const sessionCodes = session ? codesIn(session.from, session.to) : [];
  const figures = useMemo(() => figureSource(looks), [looks]);
  const bounded = useMemo<BoundedReplay | null>(
    () => (night && session ? { night: sessionNight(night, session), urls: localUrls(), figures, start3d: !!figures, seek: seekReq } : null),
    [night, session, seekReq, figures]);
  const mimic = typeof window !== 'undefined' ? (window as unknown as { mimic?: MimicBridge }).mimic : undefined;

  return (
    <div className="space-y-4">
      <section id="my-replay" className="bg-panel border border-border rounded-lg p-6">
        <div className="flex items-start gap-3">
          <h2 className="text-2xl text-gold mb-1"><span aria-hidden>🎬 </span>My replay</h2>
          <button type="button" onClick={load}
            className="ml-auto text-[11px] px-2 py-0.5 rounded border border-border text-dim hover:text-text">
            Reload
          </button>
        </div>
        <div className="text-sm text-dim leading-6">
          Play back where you and your raid stood, minute by minute, from the recording Mimic keeps <b className="text-text">on this PC</b>{' '}
          while you play with Zeal connected. Pick a night and drag the time slider, or press play. Solo or in a group, it records just you.
        </div>
        {nights && nights.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-dim">
            <label className="flex items-center gap-1.5">
              <span>Night</span>
              <select className={select} value={night?.night_key ?? ''} onChange={e => { setSessionFrom(null); setNightKey(e.target.value); }}>
                {nights.map(n => (
                  <option key={n.night_key} value={n.night_key}>
                    {n.night_key} · {etDay.format(Date.parse(n.first))} · {n.sessions.length} {n.sessions.length === 1 ? 'session' : 'sessions'}
                    {codesIn(Date.parse(n.first), Date.parse(n.last) + MINUTE_MS).map(c => ` · Raid code ${c}`).join('')}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span>Session</span>
              <select className={select} value={session?.from ?? ''} onChange={e => setSessionFrom(Number(e.target.value))}>
                {(night?.sessions ?? []).map(s => (
                  <option key={s.from} value={s.from}>{sessionLabel(s)}{codesIn(s.from, s.to).map(c => ` · Raid code ${c}`).join('')}</option>
                ))}
              </select>
            </label>
            {(sessionCodes.length > 0 || nightCodes.length > 0) && (
              <span className="flex flex-wrap items-center gap-1" data-raid-code={(sessionCodes[0] ?? nightCodes[0])}>
                {(sessionCodes.length ? sessionCodes : nightCodes).map(c => (
                  <span key={c} className="text-[10px] uppercase tracking-wide px-1.5 py-px rounded border border-blue/50 text-blue"
                    title="Minutes recorded under this raid code, or merged in from another raider’s pack">Raid code {c}</span>
                ))}
              </span>
            )}
          </div>
        )}
      </section>

      {missing && <p className="rounded-md border border-border bg-panel p-4 text-sm text-orange">Mimic has no recording of that moment (Zeal was not connected).</p>}
      {err && (
        <p className="rounded-md border border-border bg-panel p-4 text-sm text-orange">
          Could not read the recording: {err}. Is Mimic running?
        </p>
      )}
      {!err && nights && nights.length === 0 && (
        <p className="rounded-md border border-border bg-panel p-4 text-sm text-dim">
          Nothing is recorded yet. Mimic starts a recording when Zeal is connected and you are in a zone; play a while and
          it appears here.
        </p>
      )}
      {!err && !nights && <p className="text-sm text-dim">Reading the recording…</p>}
      {looksRead && !figures && nights && nights.length > 0 && (
        <p className="rounded-md border border-border bg-panel p-4 text-sm text-dim">
          In 3D your raid shows as dots for now. To show each raider as their race and gender, build the models from your
          own EverQuest folder in Mimic&apos;s Models window (pick Old or New, then Build all).{' '}
          {mimic?.openModels && (
            <button type="button" className="underline text-text" onClick={() => { void mimic.openModels?.(); }}>Open Models</button>
          )}
        </p>
      )}
      {bounded && looksRead && (
        // The board reads its night once, so another session is another board.
        <ReplayBoard key={`${bounded.night.night_key}|${bounded.night.first}`} bounded={bounded} timeline />
      )}
      <p className="text-xs text-dim">
        Positions are the ones Zeal reported to Mimic on this PC. Map lines: Brewall&apos;s EverQuest maps, read from the files Mimic keeps on this PC.
        Boss kills come from your own fight log.
      </p>
    </div>
  );
}
