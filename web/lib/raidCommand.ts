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

// Top players by damage; the bar is their share of the whole raid's damage.
export function damageBars(players: CcPlayer[], n = 10): { name: string; dmg: number; pct: number }[] {
  const total = players.reduce((s, p) => s + Math.max(0, p.dmg), 0);
  return players.filter(p => p.dmg > 0).sort((a, b) => b.dmg - a.dmg).slice(0, n)
    .map(p => ({ name: p.name, dmg: p.dmg, pct: total > 0 ? Math.round((p.dmg / total) * 100) : 0 }));
}

export function activeTimers(timers: CcTimer[], now: number): (CcTimer & { soon: boolean })[] {
  return timers.filter(t => t.endsAt > now).sort((a, b) => a.endsAt - b.endsAt)
    .map(t => ({ ...t, soon: t.endsAt - now <= SOON_MS }));
}
