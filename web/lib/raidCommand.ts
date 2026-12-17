// Pure helpers for the /live "Command Center" variant (?v=cc). Input is the relay's merged view, which is untrusted text
// from other people's clients; nothing here builds markup, it only sorts, trims and counts.

export type CcPlayer = { name: string; dmg: number; heal: number; took: number; threat: number };
export type CcTimer = { spell: string; target: string; caster: string; endsAt: number };
export type CcFire = { text: string; at: number };
export type CcView = {
  members: number; viewers: number; stale: boolean;
  players: CcPlayer[]; roster: { name: string; hp: number }[];
  fires: CcFire[]; timers: CcTimer[];
  target: string | null; casting: string | null;
  cc?: Cc | null;
};

export const FRESH_MS = 20_000;
export const OLD_MS = 120_000;
export const SOON_MS = 10_000;

// The newest callout under 20 s is the big one; everything newer than 2 min and not the big one is the small list (max 4).
export function pickCallouts(fires: CcFire[], now: number): { latest: (CcFire & { ageSec: number }) | null; older: CcFire[] } {
  const recent = fires
    .filter(f => f.at > 0 && now - f.at <= OLD_MS)
    .sort((a, b) => b.at - a.at);
  const first = recent[0];
  const isFresh = !!first && now - first.at < FRESH_MS;
  const latest = isFresh ? { ...first, ageSec: Math.max(0, Math.round((now - first.at) / 1000)) } : null;
  return { latest, older: (isFresh ? recent.slice(1) : recent).slice(0, 4) };
}

export function lowHealth(roster: { name: string; hp: number }[], cap = 12): { low: { name: string; hp: number }[]; more: number; full: number } {
  const hurt = roster.filter(r => r.hp < 100).sort((a, b) => a.hp - b.hp);
  return { low: hurt.slice(0, cap), more: Math.max(0, hurt.length - cap), full: roster.length - hurt.length };
}

export function hpTone(hp: number): 'red' | 'gold' | 'green' {
  return hp < 35 ? 'red' : hp < 70 ? 'gold' : 'green';
}

// Top players by threat, each bar relative to the top row. The first row is who the mob is likely on.
export function threatBars(players: CcPlayer[], n = 5): { name: string; threat: number; pct: number; on: boolean }[] {
  const ranked = players.filter(p => p.threat > 0).sort((a, b) => b.threat - a.threat).slice(0, n);
  const top = ranked[0]?.threat ?? 0;
  return ranked.map((p, i) => ({ name: p.name, threat: p.threat, pct: top > 0 ? Math.round((p.threat / top) * 100) : 0, on: i === 0 }));
}

// Top players by damage; each bar is relative to the top row (top = 100%).
export function damageBars(players: CcPlayer[], n = 10): { name: string; dmg: number; pct: number }[] {
  const ranked = players.filter(p => p.dmg > 0).sort((a, b) => b.dmg - a.dmg).slice(0, n);
  const top = ranked[0]?.dmg ?? 0;
  return ranked.map(p => ({ name: p.name, dmg: p.dmg, pct: top > 0 ? Math.round((p.dmg / top) * 100) : 0 }));
}

export function activeTimers(timers: CcTimer[], now: number): (CcTimer & { soon: boolean })[] {
  return timers.filter(t => t.endsAt > now).sort((a, b) => a.endsAt - b.endsAt)
    .map(t => ({ ...t, soon: t.endsAt - now <= SOON_MS }));
}

// ---- Command Center summary (`view.cc`) published by a raider's Mimic; untrusted, rebuilt field by field. ----

export type CcCouncilRow = {
  id: number; hp: number | null; root_end: number | null; slow_end: number | null;
  mez: 'ok' | 'no' | null; mez_end: number | null; dead_at: number | null; back_at: number | null; wipe_at: number | null;
};
export type Cc = {
  at: number; stale: boolean;
  engaged: { name: string; hp: number | null; enrage: boolean; dt_at: number | null } | null;
  mt: { name: string; hp: number | null } | null;
  council: { seen: number; down: number; weaken_until: number | null; warn: string | null; rows: CcCouncilRow[] } | null;
  defensives: { name: string; what: string; until: number | null }[];
  healers: { name: string; mana: number }[];
  rez: { name: string; at: number }[];
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const cNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const cPct = (v: unknown): number | null => { const n = cNum(v); return n === null ? null : Math.max(0, Math.min(100, n)); };
const cInt = (v: unknown, lo: number, hi: number): number => { const n = cNum(v); return n === null ? lo : Math.max(lo, Math.min(hi, Math.round(n))); };
const cStr = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cList = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

export function readCc(x: unknown): Cc | null {
  if (!isObj(x)) return null;
  const at = cNum(x.at);
  if (at === null) return null;
  let engaged: Cc['engaged'] = null;
  if (isObj(x.engaged)) {
    const name = cStr(x.engaged.name, 64);
    if (name) engaged = { name, hp: cPct(x.engaged.hp), enrage: x.engaged.enrage === true, dt_at: cNum(x.engaged.dt_at) };
  }
  let mt: Cc['mt'] = null;
  if (isObj(x.mt)) {
    const name = cStr(x.mt.name, 24);
    if (name) mt = { name, hp: cPct(x.mt.hp) };
  }
  let council: Cc['council'] = null;
  if (isObj(x.council)) {
    const c = x.council;
    const rows: CcCouncilRow[] = [];
    for (const r of cList(c.rows, 12)) {
      if (!isObj(r)) continue;
      const id = cNum(r.id);
      if (id === null || !Number.isInteger(id) || id < 1 || id > 65535) continue;
      rows.push({
        id, hp: cPct(r.hp), root_end: cNum(r.root_end), slow_end: cNum(r.slow_end),
        mez: r.mez === 'ok' || r.mez === 'no' ? r.mez : null, mez_end: cNum(r.mez_end),
        dead_at: cNum(r.dead_at), back_at: cNum(r.back_at), wipe_at: cNum(r.wipe_at),
      });
    }
    council = { seen: cInt(c.seen, 0, 12), down: cInt(c.down, 0, 12), weaken_until: cNum(c.weaken_until), warn: cStr(c.warn, 120) || null, rows };
  }
  const defensives = cList(x.defensives, 20).flatMap(d => {
    if (!isObj(d)) return [];
    const name = cStr(d.name, 24), what = cStr(d.what, 60);
    return name && what ? [{ name, what, until: cNum(d.until) }] : [];
  });
  const healers = cList(x.healers, 20).flatMap(h => {
    if (!isObj(h)) return [];
    const name = cStr(h.name, 24), mana = cPct(h.mana);
    return name && mana !== null ? [{ name, mana }] : [];
  });
  const rez = cList(x.rez, 20).flatMap(r => {
    if (!isObj(r)) return [];
    const name = cStr(r.name, 24), t = cNum(r.at);
    return name && t !== null ? [{ name, at: t }] : [];
  });
  return { at, stale: x.stale === true, engaged, mt, council, defensives, healers, rez };
}

// m:ss countdown, never negative.
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function councilHpTone(hp: number): 'red' | 'gold' | 'green' {
  return hp < 20 ? 'red' : hp < 50 ? 'gold' : 'green';
}

export type CouncilChip = { text: string; tone: 'red' | 'green' | 'plain' };
export type CouncilLine = { id: number; label: string; hp: number | null; dead: boolean; chips: CouncilChip[] };

// Labels follow the stable id order (1..12); display order is hp ascending with the dead last.
export function councilLines(rows: CcCouncilRow[], now: number): CouncilLine[] {
  const byId = [...rows].sort((a, b) => a.id - b.id);
  const label = new Map(byId.map((r, i) => [r.id, `Councilman ${i + 1}`]));
  const isDead = (r: CcCouncilRow) => r.dead_at !== null;
  const ordered = [...rows].sort((a, b) =>
    Number(isDead(a)) - Number(isDead(b)) || (a.hp ?? 101) - (b.hp ?? 101) || a.id - b.id);
  return ordered.map(r => {
    const chips: CouncilChip[] = [];
    if (isDead(r)) {
      chips.push({ text: r.back_at !== null && r.back_at > now ? `dead · back in ${clock(r.back_at - now)}` : 'dead', tone: 'plain' });
    } else {
      if (r.root_end !== null) {
        if (r.root_end > now) chips.push({ text: `root ${clock(r.root_end - now)}`, tone: r.root_end - now < 10_000 ? 'red' : 'plain' });
        else if (now - r.root_end <= 60_000) chips.push({ text: 'root off', tone: 'red' });
      }
      if (r.slow_end !== null && r.slow_end > now) chips.push({ text: `slow ${clock(r.slow_end - now)}`, tone: r.slow_end - now < 10_000 ? 'red' : 'plain' });
      if (r.mez === 'no') chips.push({ text: 'NO MEZ', tone: 'red' });
      else if (r.mez === 'ok') chips.push({ text: 'mez ok', tone: 'green' });
      if (r.wipe_at !== null && r.wipe_at > now) chips.push({ text: `wipe ${clock(r.wipe_at - now)}`, tone: 'plain' });
    }
    return { id: r.id, label: label.get(r.id) ?? 'Councilman', hp: r.hp, dead: isDead(r), chips };
  });
}
