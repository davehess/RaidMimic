// Pure parser + reducer for /live "My log file". It reads EverQuest log lines ([Mon Dec 14 21:10:01 2026] text) and
// keeps a small live picture: zone, target, this fight's damage and DPS, recent fights, damage taken, last cast,
// deaths and raid callouts. No DOM, no clock of its own: every function is handed `nowMs`, so tests drive time.
//
// The melee verb list and the line shapes follow the agent (packages/wolfpack-logsync/index.js parseEvent and its
// ATTACK_VERBS_RX); the web copy is shorter on purpose (a live HUD, not a parse).

export const FIGHT_GAP_MS = 8000;      // a fight ends after this long without your damage
export const TAKEN_WINDOW_MS = 10000;  // "damage taken" looks back this far
export const MAX_FIGHTS = 5;
export const MAX_CALLOUTS = 8;

export type Ev =
  | { kind: 'zone'; zone: string }
  | { kind: 'dealt'; target: string; amount: number; nonMelee: boolean }
  | { kind: 'taken'; attacker: string; amount: number }
  | { kind: 'cast'; spell: string }
  | { kind: 'death'; by: string }
  | { kind: 'kill'; target: string }
  | { kind: 'callout'; name: string; text: string };

export type Fight = { target: string; dmg: number; secs: number; dps: number };
export type LiveState = {
  zone: string | null;
  target: string | null;
  fight: { target: string; dmg: number; start: number; last: number } | null;
  fights: Fight[];
  taken: { at: number; who: string; amt: number }[];
  cast: { spell: string; at: number } | null;
  deaths: number;
  kills: number;
  callouts: { name: string; text: string; at: number }[];
};

export const initialState = (): LiveState => ({
  zone: null, target: null, fight: null, fights: [], taken: [], cast: null, deaths: 0, kills: 0, callouts: [],
});

const STAMP = /^\[[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}\] (.*)$/;

// Second-person melee: "You slash a gnoll for 12 points of damage." (agent: ATTACK_VERBS_RX, bare forms for "You").
const SELF_VERBS = 'hit|slash|pierce|crush|kick|bash|backstab|punch|strike|bite|claw|gore|maul|slam|smash|sting|rend';
const SELF_HIT = new RegExp(`^You (?:${SELF_VERBS}) (.+?) for (\\d+)(?: \\(\\d+\\))? points? of (non-melee )?damage\\.?$`, 'i');
// Third-person verbs end in s/es: "a gnoll hits YOU for 9 points of damage."
const OTHER_VERBS = 'hits|slashes|pierces|crushes|kicks|bashes|backstabs|punches|strikes|bites|claws|gores|mauls|slams|smashes|stings|rends|pummels|mangles|slices|stabs|smites|bludgeons|hacks|chops|gouges|lashes|thrashes|tramples|swipes|buffets|tears|snaps|stomps|chomps|gnaws|pecks|whips|jabs|thrusts|sweeps|raps|crunches|nicks|swings';
const HIT_ME = new RegExp(`^(.+?) (?:${OTHER_VERBS}) YOU for (\\d+)(?: \\(\\d+\\))? points? of damage\\.?$`, 'i');
// Unattributed spell damage; the agent keeps the same shape ("Lord of Ire was hit by non-melee for 14 points of damage.").
const NON_MELEE = /^(.+?) was hit by non-melee for (\d+) points? of damage\.?$/i;
const ZONE = /^You have entered (.+?)\.$/;
const CAST = /^You begin casting (.+?)\.$/;
const DIED = /^You have been slain by (.+?)!$/;
const SLAIN_BY = /^(.+?) has been slain by (.+?)!$/;
const SLAIN_YOU = /^You have slain (.+?)!$/;
// "Fargan tells the raid,  'text'" (two spaces on some clients); your own is "You tell your raid, 'text'".
const RAID_SAY = /^(\S+) tells the raid,\s+'(.*)'$/;
const RAID_SELF = /^You tell your raid,\s+'(.*)'$/;

export function parseLine(line: string): Ev | null {
  const m0 = STAMP.exec(line.replace(/\r$/, ''));
  if (!m0) return null;
  const body = m0[1];
  let m: RegExpExecArray | null;
  if ((m = ZONE.exec(body))) return { kind: 'zone', zone: m[1] };
  if ((m = SELF_HIT.exec(body))) return { kind: 'dealt', target: m[1], amount: parseInt(m[2], 10), nonMelee: !!m[3] };
  if ((m = HIT_ME.exec(body))) return { kind: 'taken', attacker: m[1], amount: parseInt(m[2], 10) };
  if ((m = NON_MELEE.exec(body))) return { kind: 'dealt', target: m[1], amount: parseInt(m[2], 10), nonMelee: true };
  if ((m = CAST.exec(body))) return { kind: 'cast', spell: m[1] };
  if ((m = DIED.exec(body))) return { kind: 'death', by: m[1] };
  if ((m = SLAIN_YOU.exec(body))) return { kind: 'kill', target: m[1] };
  if ((m = SLAIN_BY.exec(body))) return m[2].toUpperCase() === 'YOU' ? { kind: 'kill', target: m[1] } : null;
  if ((m = RAID_SAY.exec(body))) return { kind: 'callout', name: m[1], text: m[2] };
  if ((m = RAID_SELF.exec(body))) return { kind: 'callout', name: 'You', text: m[1] };
  return null;
}

const closeFight = (s: LiveState): LiveState => {
  const f = s.fight;
  if (!f) return s;
  const secs = Math.max(1, (f.last - f.start) / 1000);
  const done: Fight = { target: f.target, dmg: f.dmg, secs: Math.round(secs * 10) / 10, dps: Math.round(f.dmg / secs) };
  return { ...s, fight: null, fights: [done, ...s.fights].slice(0, MAX_FIGHTS) };
};

// Housekeeping that depends only on the clock: end a quiet fight, drop old damage-taken rows.
export function tick(s: LiveState, nowMs: number): LiveState {
  let out = s;
  if (out.fight && nowMs - out.fight.last > FIGHT_GAP_MS) out = closeFight(out);
  if (out.taken.length && out.taken.some(t => nowMs - t.at > TAKEN_WINDOW_MS)) {
    out = { ...out, taken: out.taken.filter(t => nowMs - t.at <= TAKEN_WINDOW_MS) };
  }
  return out;
}

export function reduce(state: LiveState, ev: Ev, nowMs: number): LiveState {
  const s = tick(state, nowMs);
  switch (ev.kind) {
    case 'zone':
      return { ...closeFight(s), zone: ev.zone, target: null };
    case 'dealt': {
      // Spell damage has no caster in the log; count it as yours only when it lands on what you are fighting.
      if (ev.nonMelee && ev.target !== s.target && !(s.fight && s.fight.target === ev.target)) return s;
      const f = s.fight ?? { target: ev.target, dmg: 0, start: nowMs, last: nowMs };
      return { ...s, target: ev.target, fight: { ...f, dmg: f.dmg + ev.amount, last: nowMs } };
    }
    case 'taken':
      return { ...s, taken: [...s.taken, { at: nowMs, who: ev.attacker, amt: ev.amount }].slice(-200) };
    case 'cast':
      return { ...s, cast: { spell: ev.spell, at: nowMs } };
    case 'death':
      return { ...closeFight(s), deaths: s.deaths + 1 };
    case 'kill':
      return { ...s, kills: s.kills + 1 };
    case 'callout':
      return { ...s, callouts: [{ name: ev.name, text: ev.text, at: nowMs }, ...s.callouts].slice(0, MAX_CALLOUTS) };
  }
}

// What the panel shows, derived from state + clock.
export function fightNow(s: LiveState, nowMs: number): { target: string; dmg: number; secs: number; dps: number } | null {
  const f = s.fight;
  if (!f || nowMs - f.last > FIGHT_GAP_MS) return null;
  const secs = Math.max(1, (f.last - f.start) / 1000);
  return { target: f.target, dmg: f.dmg, secs: Math.round(secs * 10) / 10, dps: Math.round(f.dmg / secs) };
}

export function takenNow(s: LiveState, nowMs: number): { total: number; top: { name: string; amt: number }[] } {
  const by = new Map<string, number>();
  let total = 0;
  for (const t of s.taken) {
    if (nowMs - t.at > TAKEN_WINDOW_MS) continue;
    total += t.amt;
    by.set(t.who, (by.get(t.who) ?? 0) + t.amt);
  }
  const top = [...by.entries()].map(([name, amt]) => ({ name, amt })).sort((a, b) => b.amt - a.amt).slice(0, 3);
  return { total, top };
}

// eqlog_<Character>_pq.proj.txt → Character (null when the name does not match).
export function characterFromLogName(name: string): string | null {
  const m = /^eqlog_(.+)_pq\.proj\.txt$/i.exec(name);
  return m ? m[1] : null;
}

// Which log is being played? Windows does not move a log's "modified" time while EverQuest holds it open, so the
// newest-looking file is often the wrong one. The file that GREW most since the last look is the live one; null when
// nothing grew (a file seen for the first time has no "before" and does not count).
export function growingLog(list: { name: string; size: number }[], prev: Map<string, number>): string | null {
  let best: string | null = null, bestGrowth = 0;
  for (const f of list) {
    const before = prev.get(f.name);
    const growth = before == null ? 0 : f.size - before;
    if (growth > bestGrowth) { bestGrowth = growth; best = f.name; }
  }
  return best;
}
