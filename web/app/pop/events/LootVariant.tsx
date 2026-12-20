// /pop/events?v=b — the loot tables, one zone at a time, laid out per event for a class (the guild lead, 2026-12-18: "good
// design for us for upgrades in time, we can add this to our wishlisting"). A variant of the existing page: the default
// (no ?v=) is untouched. Stats are the Quarm mirror's (eqemu_items); Quarm has no endurance or heroic stats.
//
// What is cached and what is not. The drops, items and spell names come from loadEventsData (six hours, shared, no member
// in it). Everything about the VIEWER is read here, per request, outside that cache: their characters, the gear one of them
// wears (character_gear, opt-outs honoured before the first gear read) and their wishlist state. Signed out, the page shows
// the tables only: no Upgrade column, no wishlist button.
//
// Rows are <details>: tap a row for the item's slot, stats, resists, effects, classes and where it drops. No client script
// beyond the wishlist control, which is the shared component.
import Link from 'next/link';
import { supabaseAdmin } from '@/lib/supabase';
import { selectAll } from '@/lib/selectAll';
import { ownedCharacters, type OwnedChar } from '@/lib/ownedCharacters';
import { loadItems } from '@/lib/gearUpgradesLoad';
import { loadWishView, type WishView } from '@/lib/wishlistLoad';
import { wishlistCharacters, pickDefaultCharacter } from '@/lib/wishlistPick';
import WishlistControls from '@/components/WishlistControls';
import { GUILD_TAG } from '@/lib/guild';
import { EVENTS, eventZones } from '@/lib/popEvents';
import { SCORE_CLASSES, classToken, classFromToken } from '@/lib/popEventsScore';
import { isOptedOut, scoredClass, statValue, type Equipped } from '@/lib/gearUpgrades';
import { classesOf, deltaText, isGain, lootRows, slotLabel, upgradeFor, type LootRow, type Upgrade } from '@/lib/popLoot';
import type { EventsData } from './load';

export type VariantParams = { zone?: string; class?: string; char?: string };
export const DEFAULT_LOOT_ZONE = 'potimeb';

const href = (p: VariantParams) => {
  const q = new URLSearchParams({ v: 'b' });
  if (p.zone) q.set('zone', p.zone);
  if (p.class) q.set('class', p.class);
  if (p.char) q.set('char', p.char);
  return `/pop/events?${q}`;
};
const chip = (on: boolean) =>
  `inline-block rounded border px-2 py-1 text-xs ${on ? 'border-gold text-gold' : 'border-border text-dim hover:text-text'}`;
const pctText = (n: number) => (n >= 99.95 ? 'always' : n >= 10 ? `${Math.round(n)}%` : `${Number(n.toFixed(1))}%`);
const num = (v: number | null | undefined) => (v ? String(v) : '');

// The columns of a row, wide screens: name, AC, HP, Mana, Dmg, Dly, Ratio, effects, chance, upgrade.
const GRID = 'lg:grid lg:grid-cols-[minmax(11rem,1.5fr)_3rem_3.5rem_3.5rem_3rem_3rem_3.5rem_minmax(10rem,1.4fr)_4rem_minmax(8rem,1fr)] lg:items-baseline lg:gap-x-2';

type Viewer = {
  owned: OwnedChar[];
  char: OwnedChar | null;          // the character whose gear and class drive the page
  base: string | null;             // its scored base class
  race: string | null;
  equipped: Equipped[] | null;     // null: no gear on file (or opted out), so no Upgrade column
  optedOut: boolean;
};

async function loadViewer(userId: string, owned: OwnedChar[], wanted: string | undefined): Promise<Viewer> {
  const names = wishlistCharacters(owned);                         // main first, hidden ones tucked away
  const usable = owned.filter(o => names.includes(o.name) && scoredClass(o.class));
  const want = wanted?.toLowerCase();
  const char = usable.find(o => o.name.toLowerCase() === want) ?? usable.find(o => o.name === pickDefaultCharacter(names)) ?? usable[0] ?? null;
  const v: Viewer = { owned, char, base: scoredClass(char?.class), race: null, equipped: null, optedOut: false };
  if (!char || !/^[A-Za-z]{2,}$/.test(char.name)) return v;
  try {
    const sb = supabaseAdmin();
    // The owner's opt-outs come first: an opted-out character's gear is never read (as /me/upgrades does).
    const { data: flagRows } = await sb.from('characters').select('race, class, exclude_inventory, exclude_from_stats')
      .eq('guild_id', GUILD_TAG).ilike('name', char.name).limit(1);
    const flags = ((flagRows ?? [])[0] ?? null) as { race: string | null; class: string | null; exclude_inventory: boolean | null; exclude_from_stats: boolean | null } | null;
    if (isOptedOut(flags)) return { ...v, optedOut: true };
    v.race = flags?.race ?? null;
    const gear = await selectAll<{ loc: string; slot: string; item_id: number }>((from, to) => sb
      .from('character_gear').select('loc, slot, item_id').eq('guild_id', GUILD_TAG).ilike('character', char.name)
      .order('character').order('loc').order('slot').range(from, to) as any);
    const worn = gear.filter(g => g.loc === 'equipped');
    if (worn.length === 0) return v;
    const items = await loadItems(sb, worn.map(w => w.item_id));
    v.equipped = worn.flatMap(w => { const item = items.get(w.item_id); return item ? [{ slot: w.slot, item }] : []; });
    if (v.equipped.length === 0) v.equipped = null;
  } catch { v.equipped = null; }   // a failed gear read hides the column, never the page
  return v;
}

export default async function LootVariant({ data, params, userId }: { data: EventsData; params: VariantParams; userId: string | null }) {
  const zones = eventZones();
  const zone = zones.some(z => z.zone === params.zone) ? params.zone! : (zones.some(z => z.zone === DEFAULT_LOOT_ZONE) ? DEFAULT_LOOT_ZONE : zones[0].zone);
  const zoneName = zones.find(z => z.zone === zone)!.zoneName;

  const owned = userId ? await ownedCharacters(userId).catch(() => [] as OwnedChar[]) : [];
  const viewer = userId ? await loadViewer(userId, owned, params.char) : null;

  // Class: ?class=<token> wins, ?class=any is "Any class", else the picked character's class when signed in.
  const explicit = params.class === 'any' ? 'any' : classFromToken(params.class);
  const cls: string | null = explicit === 'any' ? null : explicit ?? viewer?.base ?? null;

  const items = new Map(data.items.map(i => [i.id, i]));
  const spells = new Map(data.spells);
  const drops = new Map<number, typeof data.drops>();
  for (const d of data.drops) { if (!drops.has(d.npc_id)) drops.set(d.npc_id, []); drops.get(d.npc_id)!.push(d); }

  const events = EVENTS.filter(e => e.zone === zone).map(e => ({ e, rows: lootRows(e, drops, items, cls) }));
  const shownIds = [...new Set(events.flatMap(x => x.rows.map(r => r.item.id)))];

  // Per member, per request: the wishlist state of what is on screen.
  let wish: WishView | null = null;
  if (userId && viewer) wish = await loadWishView(userId, shownIds, { preferred: viewer.char?.name ?? null, owned }).catch(() => null);

  const upgradeOn = !!(viewer?.equipped && viewer.base);
  const pick = (p: Partial<VariantParams>): VariantParams => ({
    zone, class: params.class, char: params.char, ...p,
  });
  const charChoices = viewer ? owned.filter(o => wishlistCharacters(owned).includes(o.name) && scoredClass(o.class)) : [];

  return (
    <div className="mx-auto max-w-6xl py-2">
      <h1 className="text-2xl text-gold">PoP loot by event</h1>
      <p className="mt-1 max-w-3xl text-sm text-dim">
        {zoneName}: what each event drops that {cls ? `a ${cls}` : 'any class'} can wear, with the stats from the server&apos;s tables.
        Tap a row for the rest.
        <Link href="/pop/events" className="ml-2 text-blue hover:underline">Ranking view</Link>
      </p>

      <section aria-label="Zone and class" className="mt-4 space-y-2 rounded-lg border border-border bg-panel p-3 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-20 text-[11px] uppercase tracking-wider text-dim">Zone</span>
          {zones.map(z => (
            <Link key={z.zone} href={href(pick({ zone: z.zone }))} className={chip(z.zone === zone)} aria-current={z.zone === zone ? 'true' : undefined}>{z.zoneName}</Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-20 text-[11px] uppercase tracking-wider text-dim">Class</span>
          <Link href={href(pick({ class: 'any' }))} className={chip(!cls)}>Any class</Link>
          {SCORE_CLASSES.map(c => (
            <Link key={c} href={href(pick({ class: classToken(c) }))} className={chip(cls === c)} aria-current={cls === c ? 'true' : undefined}>{c}</Link>
          ))}
        </div>
        {charChoices.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-20 text-[11px] uppercase tracking-wider text-dim">Character</span>
            {charChoices.map(o => (
              <Link key={o.name} href={href(pick({ char: o.name }))} className={chip(o.name === viewer?.char?.name)} aria-current={o.name === viewer?.char?.name ? 'true' : undefined}>
                {o.name} <span className="text-dim">{scoredClass(o.class)}</span>
              </Link>
            ))}
          </div>
        )}
        {viewer?.char && (
          <p className="text-[11px] text-dim">
            {viewer.optedOut
              ? `${viewer.char.name} is opted out of inventory tracking, so there is no Upgrade column.`
              : upgradeOn
                ? `Upgrade compares each drop with what ${viewer.char.name} wears now, scored as a ${viewer.base}.`
                : `No gear on file for ${viewer.char.name} yet, so there is no Upgrade column.`}
          </p>
        )}
        {!userId && <p className="text-[11px] text-dim"><Link href="/auth/signin?next=/pop/events%3Fv%3Db" className="text-blue hover:underline">Sign in</Link> to compare with your gear and add to your wishlist.</p>}
      </section>

      <div className="mt-4 space-y-5">
        {events.map(({ e, rows }) => (
          <section key={e.slug} id={e.slug} className="scroll-mt-16 rounded-lg border border-border bg-panel p-3">
            <h2 className="text-base text-gold">{e.name}</h2>
            {rows.length === 0 ? (
              <p className="mt-1 text-xs text-dim">No wearable drops{cls ? ` for a ${cls}` : ''} in the loot tables for this event.</p>
            ) : (
              <>
                <div className={`mt-2 hidden border-b border-border pb-1 text-[11px] uppercase tracking-wider text-dim ${GRID} lg:grid`}>
                  <span>Item</span><span className="text-right">AC</span><span className="text-right">HP</span><span className="text-right">Mana</span>
                  <span className="text-right">Dmg</span><span className="text-right">Dly</span><span className="text-right">Ratio</span>
                  <span>Click / Proc / Focus</span><span className="text-right">Drops</span><span>{upgradeOn ? 'Upgrade' : ''}</span>
                </div>
                <ul className="mt-1 divide-y divide-border/60">
                  {rows.map(r => (
                    <LootRowView key={r.item.id} r={r} eventName={e.name} zoneName={e.zoneName} spells={spells}
                      up={upgradeOn ? upgradeFor(r.item, viewer!.base!, viewer!.race, viewer!.equipped!) : null} showUp={upgradeOn} wish={wish} />
                  ))}
                </ul>
              </>
            )}
          </section>
        ))}
      </div>
      <p className="mt-4 text-[11px] text-dim">
        Drop chance is per roll of the best mob that drops it. Stats are Quarm&apos;s: no endurance or heroic stats exist here. Ratio is damage ÷ delay.
        Upgrade uses level 65, stats near cap and no AA raises, the gear finder&apos;s own scoring.
      </p>
    </div>
  );
}

function Cell({ label, v, right = true }: { label: string; v: string; right?: boolean }) {
  // Phone: a labelled chip, only when there is a value. Wide: a table cell, "–" when empty.
  return (
    <span className={`${v ? 'inline' : 'hidden lg:inline'} tabular-nums ${right ? 'lg:text-right' : ''} ${v ? '' : 'text-dim'}`}>
      <span className="mr-1 text-dim lg:hidden">{label}</span>{v || '–'}
    </span>
  );
}

function LootRowView({ r, eventName, zoneName, spells, up, showUp, wish }: {
  r: LootRow; eventName: string; zoneName: string; spells: Map<number, string>; up: Upgrade | null; showUp: boolean; wish: WishView | null;
}) {
  const it = r.item;
  const nm = (id: number | null) => (id && id > 0 ? spells.get(id) ?? `spell ${id}` : null);
  const click = nm(it.clickeffect), proc = nm(it.proc_effect), focus = nm(it.focus_effect), worn = nm(it.worneffect);
  const ratio = statValue(it, 'dmgRatio');
  const effects = [click && `Click: ${click}`, proc && `Proc: ${proc}`, focus && `Focus: ${focus}`].filter(Boolean) as string[];
  const extra = [
    ['STR', it.str], ['STA', it.sta], ['AGI', it.agi], ['DEX', it.dex], ['WIS', it.wis], ['INT', it.intel], ['CHA', it.cha],
    ['MR', it.mr], ['CR', it.cr], ['DR', it.dr], ['FR', it.fr], ['PR', it.pr],
    ['ATK', it.attack], ['Haste', it.haste], ['HP regen', it.regen], ['Mana regen', it.manaregen], ['Dmg shield', it.damageshield],
  ].filter(([, v]) => v).map(([k, v]) => `${k} ${v}`);
  return (
    <li className="flex flex-col gap-1 py-1.5 sm:flex-row sm:items-start sm:gap-2">
      <details className="group min-w-0 flex-1">
        <summary className={`cursor-pointer list-none text-xs marker:content-none hover:bg-border/20 ${GRID}`}>
          <span className="block min-w-0">
            <Link href={`/db/item/${it.id}`} className="text-text hover:underline">{it.name ?? `item ${it.id}`}</Link>
            <span className="ml-1 text-[11px] text-dim">{slotLabel(it)}</span>
          </span>
          <span className="mt-0.5 flex flex-wrap gap-x-3 lg:contents">
            <Cell label="AC" v={num(it.ac)} /><Cell label="HP" v={num(it.hp)} /><Cell label="Mana" v={num(it.mana)} />
            <Cell label="Dmg" v={num(it.damage)} /><Cell label="Dly" v={num(it.delay)} />
            <Cell label="Ratio" v={ratio ? ratio.toFixed(2) : ''} />
          </span>
          <span className={`${effects.length ? 'block' : 'hidden lg:block'} text-dim`}>{effects.join(' · ') || '–'}</span>
          <span className="tabular-nums lg:text-right">
            <span className="mr-1 text-dim lg:hidden">Drops</span>{pctText(r.chance)}{r.rolls > 1 && <span className="text-dim"> ×{r.rolls}</span>}
          </span>
          {showUp && <UpgradeCell up={up} />}
        </summary>
        <dl className="mt-1 grid gap-x-3 gap-y-0.5 rounded border border-border/60 bg-bg p-2 text-xs sm:grid-cols-[6rem_1fr]">
          <dt className="text-dim">Slot</dt><dd>{slotLabel(it)}{it.required_level ? ` · level ${it.required_level}` : ''}</dd>
          {extra.length > 0 && (<><dt className="text-dim">Stats</dt><dd className="tabular-nums">{extra.join(' · ')}</dd></>)}
          {(effects.length > 0 || worn) && (<><dt className="text-dim">Effects</dt><dd>{[...effects, worn && `Worn: ${worn}`].filter(Boolean).join(' · ')}</dd></>)}
          <dt className="text-dim">Classes</dt><dd>{classesOf(it)}</dd>
          <dt className="text-dim">Raid</dt><dd>{eventName} in {zoneName}{r.from.length ? ` (${r.from.join(', ')})` : ''}</dd>
          {up?.kind === 'delta' && up.replaces && (<><dt className="text-dim">Replaces</dt><dd>{up.replaces} ({up.slot})</dd></>)}
        </dl>
      </details>
      {wish && (
        <div className="shrink-0 text-xs">
          <WishlistControls
            compact itemId={it.id} itemName={it.name ?? `item ${it.id}`} enabled={wish.enabled}
            characters={wish.characters} defaultCharacter={wish.defaultCharacter}
            states={wish.states.get(it.id) ?? {}}
          />
        </div>
      )}
    </li>
  );
}

function UpgradeCell({ up }: { up: Upgrade | null }) {
  if (!up) return <span className="hidden lg:block" />;
  if (up.kind === 'worn') return <span className="block text-dim">worn now</span>;
  const text = deltaText(up.diffs);
  if (!text) return <span className="block text-dim" title={`${up.slot}`}>no change · {up.slot}</span>;
  return (
    <span className={`block tabular-nums ${isGain(up) ? 'text-green' : 'text-dim'}`} title={`${up.slot}, score ${up.gain >= 0 ? '+' : '−'}${Math.abs(Math.round(up.gain * 10) / 10)}`}>
      {text}<span className="text-dim"> {up.slot}</span>
    </span>
  );
}
