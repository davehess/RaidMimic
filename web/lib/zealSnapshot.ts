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
export const EVENT = { death: 7, spell: 9, consider: 10 } as const;

type Obj = Record<string, unknown>;
export type ZealEvent = { type: number; at: number; data: Obj };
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
      if (isObj(e) && num(e.type) != null) events.push({ type: e.type as number, at: num(e.at) ?? 0, data: isObj(e.data) ? e.data : {} });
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
