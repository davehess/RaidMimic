// The PQDI link for the mob you target. Zeal gives a spawn id and a name; PQDI wants the catalog npc id. NPC ids encode
// the zone (id = zone id * 1000 + n), so one small read of the PUBLIC catalog (eqemu_npc_types: id, name) inside the
// zone's id range, matched on the name, finds it. One request per new (zone, name); the answer is kept in memory.
// Only the zone number and the target's name reach the catalog: no character, no log text.
import { pqdiNpcUrl } from './zoneTimers';

// One spelling for a mob name from the pipe ("A Rathe Councilman") and the catalog ("a_rathe_councilman00"):
// lower case, underscores as spaces, backticks and a leading #!~ dropped, a trailing duplicate number dropped.
export function npcNameKey(n: unknown): string {
  return String(n == null ? '' : n).toLowerCase()
    .replace(/_/g, ' ')
    .replace(/[`'’]/g, '')
    .replace(/^[#!~]+/, '')
    .replace(/(?<=[a-z])\d+$/, '')
    .replace(/\s+/g, ' ').trim();
}

export const npcIdRange = (zone: number): [number, number] => [zone * 1000, zone * 1000 + 999];

// The ilike pattern for a catalog name: spaces become underscores (the catalog's form), LIKE specials are escaped.
// "_" stays a wildcard on purpose (it matches an underscore or a space); the exact match is made on npcNameKey.
export function npcLikePattern(name: string): string {
  return String(name).trim().replace(/[\\%]/g, c => '\\' + c).replace(/\s+/g, '_');
}

export type NpcRow = { id: number; name: string };
// The lowest id in the rows whose name matches; null when none does.
export function pickNpc(rows: NpcRow[] | null | undefined, name: string): number | null {
  const want = npcNameKey(name);
  if (!want) return null;
  const hit = (rows ?? []).filter(r => typeof r.id === 'number' && npcNameKey(r.name) === want).map(r => r.id);
  return hit.length ? Math.min(...hit) : null;
}

export type CatalogReader = (zone: number, pattern: string) => Promise<NpcRow[]>;
const cache = new Map<string, Promise<number | null>>();

// npc id for (zone, name), cached. A failed read is not cached, so the next target tries again.
export function lookupNpcId(zone: number, name: string, read: CatalogReader): Promise<number | null> {
  const key = `${zone}|${npcNameKey(name)}`;
  if (!Number.isInteger(zone) || zone <= 0 || !npcNameKey(name)) return Promise.resolve(null);
  const hit = cache.get(key);
  if (hit) return hit;
  const p = read(zone, npcLikePattern(name)).then(rows => pickNpc(rows, name));
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

export const pqdiUrlFor = (npcId: number | null): string | null => (npcId == null ? null : pqdiNpcUrl(npcId));
