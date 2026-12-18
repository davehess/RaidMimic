// web/lib/popLoot.ts — the per-event loot tables behind /pop/events?v=b (the guild lead, 2026-12-18: "good design for
// us for upgrades in time, we can add this to our wishlisting"). PURE: no database, no Next; the page reads the rows.
//
// Two jobs. (1) lootRows: one event's wearable drops that a class can use, one row per item (an item two mobs drop shows
// once, at its best chance). (2) upgradeFor: how a drop compares with what a character wears, for the slot it would
// replace. Stats are the Quarm mirror's own columns (eqemu_items); Quarm has no endurance and no heroic stats, so there are
// none here. The comparison is the gear finder's (web/lib/gearUpgrades.ts), at the page's usual assumptions: level 65,
// high-end stats, no AA stat raises (the same caps popEventsScore.ts scores with).
import {
  UPGRADE_SLOTS, diffStats, fitsSlot, groupPairedSlots, resolveWeights, scoreItem, scoredClass, statValue, usableByBaseClass,
  usableByRace, raceBit, type Diff, type Equipped, type ItemStats,
} from './gearUpgrades';
import { MIN_GAIN } from './gearWeights';
import { capsFor, NO_AA } from './gearCaps';
import { SCORE_CLASSES, SCORE_LEVEL, isWearable, type DropRow } from './popEventsScore';
import type { EventLike } from './popEventsScore';

export type LootRow = {
  item: ItemStats;
  /** Best chance over the event's mobs (percent per roll). */
  chance: number;
  rolls: number;
  /** The mobs that drop it, by name. */
  from: string[];
};

type NpcNamed = { npcId: number; name: string };

/** Slot as a player says it: Ear1/Ear2 is "Ear", a two-slot item reads "Primary/Secondary". */
export function slotLabel(item: ItemStats): string {
  const names = UPGRADE_SLOTS.filter(s => fitsSlot(item, s)).map(s => s.name.replace(/[12]$/, ''));
  return [...new Set(names)].join('/') || '–';
}

/** The lowest worn-slot bit an item fits, so rows of the same slot sit together. */
const slotOrder = (item: ItemStats): number => UPGRADE_SLOTS.find(s => fitsSlot(item, s))?.bit ?? 99;

/**
 * The wearable drops of one event that `cls` can use (every class when null), one row per item, grouped by slot then name.
 * `items` is the cached item read; a drop with no item row is skipped (nothing to show).
 */
export function lootRows(
  ev: EventLike & { npcs: NpcNamed[] },
  drops: ReadonlyMap<number, readonly DropRow[]>,
  items: ReadonlyMap<number, ItemStats>,
  cls: string | null,
): LootRow[] {
  const byItem = new Map<number, LootRow>();
  for (const npc of ev.npcs) {
    for (const d of drops.get(npc.npcId) ?? []) {
      const item = items.get(d.item_id);
      if (!item || !isWearable(item)) continue;
      if (cls && !usableByBaseClass(item, cls)) continue;
      const chance = Math.max(0, d.effective_chance ?? 0);
      const rolls = d.multiplier && d.multiplier > 0 ? d.multiplier : 1;
      const row = byItem.get(d.item_id);
      if (!row) byItem.set(d.item_id, { item, chance, rolls, from: [npc.name] });
      else {
        if (chance > row.chance) { row.chance = chance; row.rolls = rolls; }
        if (!row.from.includes(npc.name)) row.from.push(npc.name);
      }
    }
  }
  return [...byItem.values()].sort((a, b) =>
    slotOrder(a.item) - slotOrder(b.item) || (a.item.name ?? '').localeCompare(b.item.name ?? '') || a.item.id - b.item.id);
}

/** The class names an item's mask allows, or "All classes". */
export function classesOf(item: ItemStats): string {
  const ok = SCORE_CLASSES.filter(c => usableByBaseClass(item, c));
  return ok.length === SCORE_CLASSES.length ? 'All classes' : ok.join(' ') || 'none';
}

export type Upgrade =
  | { kind: 'worn' }                                   // the character already wears this very item
  | { kind: 'delta'; slot: string; gain: number; diffs: Diff[]; replaces: string | null };

/**
 * How `cand` compares with what the character wears where it would go. The slot it would replace is the one it gains
 * most in (for a pair of ears, wrists or rings that is the weaker of the two). null (blank on the page) when the item
 * does not fit a slot the finder works, the character cannot use it, or a weapon has no like-for-like piece wielded
 * (the finder only swaps the same weapon type).
 */
export function upgradeFor(
  cand: ItemStats, base: string, race: string | null, equipped: readonly Equipped[],
): Upgrade | null {
  if (!usableByBaseClass(cand, base) || !usableByRace(cand, raceBit(race))) return null;
  if (equipped.some(e => e.item.id === cand.id)) return { kind: 'worn' };
  const worn = equipped.map(e => e.item);
  const weights = resolveWeights(base, worn);
  const caps = capsFor({ level: SCORE_LEVEL, base, attrEnd: 'high', aa: NO_AA });
  const bySlot = new Map<string, ItemStats>();
  for (const e of equipped) if (!bySlot.has(e.slot)) bySlot.set(e.slot, e.item);

  type Hit = { slot: string; gain: number; diffs: Diff[]; cur: ItemStats | null };
  const hits: Hit[] = [];
  for (const slot of UPGRADE_SLOTS) {
    if (!fitsSlot(cand, slot)) continue;
    const cur = bySlot.get(slot.name) ?? null;
    const weapon = slot.name === 'Primary' || slot.name === 'Secondary' || slot.name === 'Range';
    if (weapon && (!cur || cur.itemtype !== cand.itemtype)) continue;
    const others = equipped.filter(e => e.slot !== slot.name).map(e => e.item);
    const gain = scoreItem(cand, weights, others, caps) - scoreItem(cur, weights, others, caps);
    hits.push({ slot: slot.name, gain, diffs: diffStats(cand, cur, weights, others, caps), cur });
  }
  if (hits.length === 0) return null;
  // Pairs (ears, wrists, rings) are one choice: the group names the pair, the best hit in it is the slot to replace.
  const groups = groupPairedSlots(hits, h => h.slot);
  const best = groups
    .map(g => ({ title: g.title, hit: g.items.reduce((a, b) => (b.gain > a.gain ? b : a)) }))
    .reduce((a, b) => (b.hit.gain > a.hit.gain ? b : a));
  return {
    kind: 'delta', slot: best.title ?? best.hit.slot, gain: best.hit.gain, diffs: best.hit.diffs,
    replaces: best.hit.cur?.name ?? null,
  };
}

/** "+12 AC +25 HP" for the biggest weighted movers (at most `max`), the finder's own labels. Empty when nothing moves. */
export function deltaText(diffs: readonly Diff[], max = 3): string {
  return diffs.slice(0, max).map(d => `${d.diff > 0 ? '+' : '−'}${Math.abs(d.diff)} ${d.label}`).join(' ');
}

/** True when the swap clears the finder's own bar for "worth suggesting". */
export const isGain = (u: Upgrade | null): boolean => !!u && u.kind === 'delta' && u.gain >= MIN_GAIN;

export { statValue, scoredClass };
