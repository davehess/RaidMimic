// Armour dye for the local replay's figures. Pure: no imports, so a test can run it and the website bundle never loads it
// (only Figures3D does, and only Mimic's local replay passes a figure source).
//
// An EverQuest character texture is named <race 3 letters><part 2 letters><material 2 digits><variant 2 digits>, e.g.
// humch0001. The part says which body slot it covers; Zeal's equipment_colors[i] dyes the slot at index i.

/** Slot index -> part code: head, chest, arms (upper arm), wrist (forearm), hands, legs, feet. */
export const SLOT_PARTS = ['he', 'ch', 'ua', 'fa', 'hn', 'lg', 'ft'] as const;

const PART_RE = /^[a-z]{3}(he|ch|ua|fa|hn|lg|ft)\d{4}/i;

/** The slot (0..6) a material or texture name belongs to, or null when it names no armour part. */
export function slotOfName(name: string | null | undefined): number | null {
  const m = PART_RE.exec(String(name || '').trim());
  return m ? SLOT_PARTS.indexOf(m[1].toLowerCase() as (typeof SLOT_PARTS)[number]) : null;
}

/** A slot's tint as 0xRRGGBB, or null when it is undyed (0, missing or not a number). */
export function tintRgb(tint: number | null | undefined): number | null {
  const n = Number(tint);
  if (!Number.isFinite(n)) return null;
  const rgb = n & 0xffffff;
  return rgb === 0 ? null : rgb;
}

/** For each name, the 0xRRGGBB it is dyed, or null. Nothing is dyed when the raider has no look data. */
export function tintsForNames(names: (string | null | undefined)[], tint: number[] | null | undefined): (number | null)[] {
  return names.map(n => {
    if (!tint) return null;
    const slot = slotOfName(n);
    return slot == null ? null : tintRgb(tint[slot]);
  });
}
