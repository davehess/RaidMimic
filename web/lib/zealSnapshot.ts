// Reads zeal_live_<Character>.json, the file Zeal's /pipefile setting rewrites in the EverQuest Logs folder (v1:
// player/raid/group/gauges/labels are Zeal's own named-pipe payloads, events are the pipe's death/spell/consider messages).
// Pure: no fetch, no DOM. Gauge ids and label ids are Zeal's (Zeal/named_pipe.cpp GaugeNames and LabelNames, v1.5.2);
// a gauge value is per-mille (0-1000).

export const STALE_MS = 5000;

// GaugeNames: 1 HP, 2 Mana, 6 Target, 11-15 Group1-5 HP (text = the member's name; a trailing * marks the leader).
export const GAUGE = { hp: 1, mana: 2, target: 6, group: [11, 12, 13, 14, 15] } as const;
// LabelNames: 17 CurrentHP, 18 MaxHP, 124 Mana, 125 MaxMana.
export const LABEL = { curHp: 17, maxHp: 18, curMana: 124, maxMana: 125 } as const;
// Pipe event types: death, spell, consider (named_pipe.h pipe_data_type).
export const EVENT = { death: 7, spell: 9, consider: 10, aaList: 13 } as const;

type Obj = Record<string, unknown>;
export type ZealEvent = { type: number; at: number; data: Obj; list: Obj[] };   // list: the objects of an array payload (type 13, the AA list)
export type Snapshot = {
  v: 1; zeal: string; character: string; at: number; seq: number;
  player: Obj | null; raid: Obj[] | null; group: Obj[] | null; gauges: Obj[] | null; labels: Obj[] | null;
  events: ZealEvent[];
};

const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const arr = (x: unknown): Obj[] | null => (Array.isArray(x) ? x.filter(isObj) : null);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown): string => (typeof x === 'string' ? x : '');

export function parseSnapshot(text: string): Snapshot | null {
  let j: unknown;
  try { j = JSON.parse(text); } catch { return null; }
  if (!isObj(j) || j.v !== 1) return null;
  const character = str(j.character).trim();
  if (!character) return null;
  const events: ZealEvent[] = [];
  if (Array.isArray(j.events)) {
    for (const e of j.events) {
      if (isObj(e) && num(e.type) != null) events.push({ type: e.type as number, at: num(e.at) ?? 0, data: isObj(e.data) ? e.data : {}, list: Array.isArray(e.data) ? e.data.filter(isObj) : [] });
    }
  }
  return {
    v: 1, zeal: str(j.zeal), character, at: num(j.at) ?? 0, seq: num(j.seq) ?? 0,
    player: isObj(j.player) ? j.player : null,
    raid: arr(j.raid), group: arr(j.group), gauges: arr(j.gauges), labels: arr(j.labels), events,
  };
}

export const isStale = (s: Snapshot, nowMs: number): boolean => nowMs - s.at > STALE_MS;

const gaugeId = (g: Obj) => num(g.type) ?? num(g.slot) ?? num(g.id);
const gauge = (s: Snapshot, id: number) => s.gauges?.find(g => gaugeId(g) === id) ?? null;
const pct = (g: Obj | null): number | null => {
  const v = g ? num(g.value) : null;
  return v == null ? null : Math.max(0, Math.min(100, v / 10));
};
const labelNum = (s: Snapshot, id: number): number | null => {
  const l = s.labels?.find(x => num(x.type) === id);
  if (!l) return null;
  const n = typeof l.value === 'number' ? l.value : parseInt(str(l.value).replace(/,/g, ''), 10);
  return Number.isFinite(n) ? n : null;
};

export type Hud = {
  character: string;
  hp: { cur: number | null; max: number | null; pct: number | null };
  mana: { cur: number | null; max: number | null; pct: number | null };
  target: { name: string; hp_pct: number | null } | null;
  zone: number | null;            // Zeal gives the zone id, not its name
  autoattack: boolean;
  group: { name: string; hp_pct: number | null; leader: boolean }[];
  deaths: { name: string; killer: string; at: number }[];
  spells: { source: string; target: string; success: boolean; at: number }[];
};

export function toHud(s: Snapshot): Hud {
  const p = s.player ?? {};
  const tg = gauge(s, GAUGE.target);
  const tname = str(p.target_name) || str(tg?.text);
  const group = GAUGE.group
    .map(id => gauge(s, id))
    .filter((g): g is Obj => !!g && str(g.text).trim() !== '')
    .map(g => {
      const raw = str(g.text).trim();
      return { name: raw.replace(/\*$/, ''), hp_pct: pct(g), leader: raw.endsWith('*') };
    });
  const recent = (type: number) => s.events.filter(e => e.type === type).slice(-5);
  return {
    character: s.character,
    hp: { cur: labelNum(s, LABEL.curHp), max: labelNum(s, LABEL.maxHp), pct: pct(gauge(s, GAUGE.hp)) },
    mana: { cur: labelNum(s, LABEL.curMana), max: labelNum(s, LABEL.maxMana), pct: pct(gauge(s, GAUGE.mana)) },
    target: tname ? { name: tname, hp_pct: pct(tg) } : null,
    zone: num(p.zone),
    autoattack: p.autoattack === true,
    group,
    deaths: recent(EVENT.death).map(e => ({ name: str(e.data.name), killer: str(e.data.killer_name), at: e.at })),
    spells: recent(EVENT.spell).map(e => ({
      source: str(e.data.source_name), target: str(e.data.target_name), success: e.data.success === true, at: e.at,
    })),
  };
}

// ── Everything else Zeal writes: the character sheet, buffs, gems, AAs, target, pet ───────────────────────────────
// Names are the agent's WP_ZLABELS / WP_ZGAUGES (packages/wolfpack-logsync/index.js), confirmed against live pipes.
// Every value arrives as text and is untrusted: decoders return strings and numbers only, the page renders them as text.
export const LABEL_NAMES: Record<number, string> = {
  1: 'Name', 2: 'Level', 3: 'Class', 4: 'Deity', 5: 'STR', 6: 'STA', 7: 'DEX', 8: 'AGI', 9: 'WIS', 10: 'INT', 11: 'CHA',
  12: 'Poison resist', 13: 'Disease resist', 14: 'Fire resist', 15: 'Cold resist', 16: 'Magic resist',
  17: 'HP current', 18: 'HP max', 19: 'HP %', 20: 'Mana %', 21: 'Endurance %', 22: 'AC (mitigation)', 23: 'ATK (offense)',
  24: 'Weight', 25: 'Weight max', 26: 'XP %', 27: 'AA XP %', 28: 'Target name', 29: 'Target HP %',
  30: 'Group 1 name', 31: 'Group 2 name', 32: 'Group 3 name', 33: 'Group 4 name', 34: 'Group 5 name',
  35: 'Group 1 HP %', 36: 'Group 2 HP %', 37: 'Group 3 HP %', 38: 'Group 4 HP %', 39: 'Group 5 HP %',
  40: 'Group pet 1 HP %', 41: 'Group pet 2 HP %', 42: 'Group pet 3 HP %', 43: 'Group pet 4 HP %', 44: 'Group pet 5 HP %',
  60: 'Spell gem 1', 61: 'Spell gem 2', 62: 'Spell gem 3', 63: 'Spell gem 4', 64: 'Spell gem 5', 65: 'Spell gem 6',
  66: 'Spell gem 7', 67: 'Spell gem 8', 68: 'Pet name', 69: 'Pet HP %', 70: 'HP cur/max text', 71: 'AA points banked',
  72: 'AA %', 73: 'Last name', 74: 'Title', 80: 'Mana cur/max text', 81: 'XP per hour', 82: 'Target pet owner',
  124: 'Mana current', 125: 'Mana max', 134: 'Casting',
};
export const GAUGE_NAMES: Record<number, string> = {
  1: 'Self HP', 2: 'Mana', 3: 'Endurance', 4: 'XP', 5: 'AA XP', 6: 'Target HP', 7: 'Cast progress', 8: 'Breath',
  9: 'Memorize', 10: 'Scribe', 11: 'Group 1 HP', 12: 'Group 2 HP', 13: 'Group 3 HP', 14: 'Group 4 HP', 15: 'Group 5 HP',
  16: 'Pet HP', 17: 'Group pet 1 HP', 18: 'Group pet 2 HP', 19: 'Group pet 3 HP', 20: 'Group pet 4 HP',
  21: 'Group pet 5 HP', 23: 'XP per hour', 24: 'Server tick', 25: 'Spell cooldown',
  26: 'Gem 1 recast', 27: 'Gem 2 recast', 28: 'Gem 3 recast', 29: 'Gem 4 recast', 30: 'Gem 5 recast',
  31: 'Gem 6 recast', 32: 'Gem 7 recast', 33: 'Gem 8 recast',
};
export const BUFF_LABELS = Array.from({ length: 15 }, (_, i) => 45 + i);   // 45-59
export const GEM_LABELS = Array.from({ length: 8 }, (_, i) => 60 + i);     // 60-67
export const GEM_GAUGES = Array.from({ length: 8 }, (_, i) => 26 + i);     // 26-33
export const TICK_SECONDS = 6;

// EQ class ids (1-15 as the pipe sends them; 16 is Berserker).
export const CLASS_NAMES: Record<number, string> = {
  1: 'Warrior', 2: 'Cleric', 3: 'Paladin', 4: 'Ranger', 5: 'Shadow Knight', 6: 'Druid', 7: 'Monk', 8: 'Bard',
  9: 'Rogue', 10: 'Shaman', 11: 'Necromancer', 12: 'Wizard', 13: 'Magician', 14: 'Enchanter', 15: 'Beastlord', 16: 'Berserker',
};

// Text to number: "4,902" -> 4902, "100%" -> 100, blank or junk -> null.
export function toNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/,/g, '').replace(/%$/, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
const labelRow = (s: Snapshot, id: number): Obj | null => s.labels?.find(x => num(x.type) === id) ?? null;
const labelText = (s: Snapshot, id: number): string => {
  const v = labelRow(s, id)?.value;
  return typeof v === 'number' ? String(v) : str(v).trim();
};
const labelN = (s: Snapshot, id: number): number | null => toNum(labelRow(s, id)?.value);

export type Sheet = {
  name: string; lastName: string; title: string; level: number | null; className: string; deity: string;
  stats: { label: string; value: number | null }[];
  resists: { label: string; value: number | null }[];
  hp: { cur: number | null; max: number | null }; mana: { cur: number | null; max: number | null };
  ac: number | null; atk: number | null; weight: { cur: number | null; max: number | null };
  xpPct: number | null; aaXpPct: number | null; aaBanked: number | null; zone: number | null;
};
export function decodeSheet(s: Snapshot): Sheet {
  const row = (ids: number[]) => ids.map(id => ({ label: LABEL_NAMES[id], value: labelN(s, id) }));
  return {
    name: labelText(s, 1) || s.character,
    // Zeal sends the last name with underscores ("the_Iron_Vale"); the gauge-1 text carries the same two words.
    lastName: labelText(s, 73).replace(/_/g, ' '),
    title: labelText(s, 74), level: labelN(s, 2), className: labelText(s, 3), deity: labelText(s, 4),
    stats: row([5, 6, 7, 8, 9, 10, 11]),
    resists: row([12, 13, 14, 15, 16]).map(r => ({ ...r, label: r.label.replace(' resist', '') })),
    hp: { cur: labelN(s, LABEL.curHp), max: labelN(s, LABEL.maxHp) },
    mana: { cur: labelN(s, LABEL.curMana), max: labelN(s, LABEL.maxMana) },
    ac: labelN(s, 22), atk: labelN(s, 23), weight: { cur: labelN(s, 24), max: labelN(s, 25) },
    xpPct: labelN(s, 26), aaXpPct: labelN(s, 27), aaBanked: labelN(s, 71), zone: num(s.player?.zone),
  };
}

export type Buff = { slot: number; name: string; secs: number | null };
// Labels 45-59: value = buff name, meta.ticks = ticks left (one tick is 6 s). Empty slots are skipped.
export function decodeBuffs(s: Snapshot): Buff[] {
  const out: Buff[] = [];
  for (const id of BUFF_LABELS) {
    const l = labelRow(s, id);
    const name = l ? str(l.value).trim() : '';
    if (!l || !name) continue;
    const t = isObj(l.meta) ? toNum(l.meta.ticks) : null;
    out.push({ slot: id - BUFF_LABELS[0] + 1, name, secs: t == null ? null : Math.max(0, t) * TICK_SECONDS });
  }
  return out;
}

export type Gem = { gem: number; spell: string; recastPct: number | null };
// Labels 60-67 are the gems; gauges 26-33 are their recast (per-mille, shown only while above zero).
export function decodeGems(s: Snapshot): Gem[] {
  const out: Gem[] = [];
  GEM_LABELS.forEach((id, i) => {
    const spell = labelText(s, id);
    if (!spell) return;
    const g = gauge(s, GEM_GAUGES[i]);
    const v = g ? num(g.value) : null;
    out.push({ gem: i + 1, spell, recastPct: v != null && v > 0 ? Math.min(100, v / 10) : null });
  });
  return out;
}

export type Aa = { id: number | null; name: string; rank: number | null };
// The newest type-13 event is the whole AA list; sorted by name.
export function decodeAas(s: Snapshot): Aa[] {
  let at = -1, list: Obj[] = [];
  for (const e of s.events) if (e.type === EVENT.aaList && e.at >= at) { at = e.at; list = e.list; }
  return list
    .map(a => ({ id: num(a.id), name: str(a.name).trim(), rank: num(a.rank) }))
    .filter(a => a.name !== '')
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Zeal 1.4.8+ adds target_loc while the target is within 250 units: an {x,y,z} object (what the agent reads), or an
// array [x,y,z]. Anything else is no reading.
export function readLoc(v: unknown): { x: number; y: number } | null {
  let x: number | null = null, y: number | null = null;
  if (Array.isArray(v)) { x = toNum(v[0]); y = toNum(v[1]); }
  else if (isObj(v)) { x = toNum(v.x); y = toNum(v.y); }
  return x == null || y == null ? null : { x, y };
}
// Distance on the ground plane, in game units, to one decimal. Null when either end is unknown.
export function distanceUnits(from: unknown, to: unknown): number | null {
  const a = readLoc(from), b = readLoc(to);
  return a && b ? Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 10) / 10 : null;
}

export type TargetInfo = {
  name: string; spawnId: number | null; level: number | null; className: string; hpPct: number | null;
  distance: number | null; zone: number | null; isNpc: boolean; race: number | null;
};
export function decodeTarget(s: Snapshot): TargetInfo | null {
  const p = s.player ?? {};
  const tg = gauge(s, GAUGE.target);
  const name = str(p.target_name).trim() || str(tg?.text).trim();
  if (!name) return null;
  const cls = num(p.target_class);
  const type = num(p.target_type);
  const sid = num(p.target_id);
  return {
    name, spawnId: sid != null && sid > 0 ? sid : null,   // a 0 is "no target", not spawn zero
    level: num(p.target_level), className: cls != null ? CLASS_NAMES[cls] ?? '' : '', hpPct: pct(tg),
    distance: distanceUnits(p.location, p.target_loc), zone: num(p.zone), isNpc: type == null || type === 1,
    race: num(p.target_race),
  };
}

export type PetInfo = { name: string; hpPct: number | null };
export function decodePet(s: Snapshot): PetInfo | null {
  const name = labelText(s, 68);
  if (!name) return null;
  const gv = num(gauge(s, 16)?.value);   // negative = no pet on that gauge
  const l = labelN(s, 69);
  if (gv != null) return { name, hpPct: gv >= 0 ? Math.min(100, gv / 10) : null };
  return { name, hpPct: l == null ? null : Math.max(0, Math.min(100, l)) };
}

export type RawRow = { key: string; value: string };
const DECODED_LABELS = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 22, 23, 24, 25, 26, 27, 68, 69,
  71, 73, 74, 124, 125, ...BUFF_LABELS, ...GEM_LABELS]);
const DECODED_GAUGES = new Set<number>([1, 2, 6, 11, 12, 13, 14, 15, 16, ...GEM_GAUGES]);
const DECODED_PLAYER = new Set(['location', 'zone', 'target_id', 'target_name', 'target_level', 'target_class', 'target_loc', 'target_type']);
const clip = (t: string) => (t.length > 160 ? t.slice(0, 160) + '…' : t);
// Whatever the page does not show above, so nothing Zeal sends is hidden: label, gauge and player fields not decoded.
export function rawRows(s: Snapshot): RawRow[] {
  const out: RawRow[] = [];
  for (const l of s.labels ?? []) {
    const id = num(l.type);
    const v = typeof l.value === 'number' ? String(l.value) : str(l.value).trim();
    if (id == null || DECODED_LABELS.has(id) || v === '') continue;
    out.push({ key: `label ${id} ${LABEL_NAMES[id] ?? ''}`.trim(), value: clip(v) });
  }
  for (const g of s.gauges ?? []) {
    const id = gaugeId(g);
    if (id == null || DECODED_GAUGES.has(id)) continue;
    const v = num(g.value);
    if (v == null || v < 0 || (v === 0 && str(g.text).trim() === '')) continue;
    out.push({ key: `gauge ${id} ${GAUGE_NAMES[id] ?? ''}`.trim(), value: clip([str(g.text).trim(), String(v)].filter(Boolean).join(' · ')) });
  }
  for (const [k, v] of Object.entries(s.player ?? {})) {
    if (DECODED_PLAYER.has(k) || v == null) continue;
    out.push({ key: `player ${k}`, value: clip(typeof v === 'object' ? JSON.stringify(v) : String(v)) });
  }
  return out;
}
