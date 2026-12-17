// The raidmimic.com top bar (the guild lead, 2026-11-09, Decision Desk pick A, centred): five plain links, and under them,
// when the page is in a section with 2+ pages, that section's pages. A SMALLER subset than wolfpack.quest's nav: only pages
// that exist on a raidmimic host. Pure data, no React, so a test can walk it. Every href is a path on a raidmimic host and
// spells no Wolf Pack address (test/raidmimic-no-wolfpack.test.js).
import { GUILDS_STAY_PATH } from './guildSites';

export interface RaidmimicPage { label: string; href: string }
export interface RaidmimicSection { key: string; label: string; href: string; pages: readonly RaidmimicPage[]; prefixes: readonly string[] }

export const RAIDMIMIC_SECTIONS: readonly RaidmimicSection[] = [
  { key: 'me', label: '/me', href: '/', prefixes: [], pages: [{ label: 'Home', href: '/' }] },
  { key: 'flagging', label: 'Flagging', href: '/characters', prefixes: ['/characters', '/demo/flags', '/demo/capture'], pages: [
    { label: 'Your characters', href: '/characters' },
    { label: 'Flags demo', href: '/demo/flags' },
    { label: 'Record for others, demo', href: '/demo/capture' },
  ] },
  // stay=1: "Your guilds" means "manage my Raid Mimic account", so it must not bounce a player to their guild's own site.
  { key: 'guild', label: 'Guild', href: GUILDS_STAY_PATH, prefixes: ['/guilds', '/register', '/setup'], pages: [
    { label: 'Your guilds', href: GUILDS_STAY_PATH },
    { label: 'Start a guild', href: '/guilds/new' },
    { label: 'For guild leaders', href: '/register' },
    { label: 'Set up', href: '/setup' },
  ] },
  // My raids leads the section (the guild lead, 2026-11-15: "the pages should be user focused").
  { key: 'raids', label: 'Raids', href: '/raids', prefixes: ['/raids', '/demo/raid', '/demo/events', '/demo'], pages: [
    { label: 'My raids', href: '/raids' },
    // "Next", not "tonight": some guilds raid midday (the guild lead, 2026-11-15).
    { label: 'Next raid, demo', href: '/demo/raid' },
    { label: 'Events, demo', href: '/demo/events' },
    { label: 'Needs board, demo', href: '/demo/events/needs' },
  ] },
  // No spectator page yet: this is the landing's "Replay & spectator" block (id="replay" in StoryParts).
  { key: 'spectator', label: 'Spectator', href: '/#replay', prefixes: [], pages: [{ label: 'Spectator', href: '/#replay' }] },
];

const norm = (path: string) => (path.split(/[?#]/)[0].replace(/\/+$/, '') || '/').toLowerCase();
const within = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

/** The section a path belongs to: exact match or a `/<path>/` prefix; the longest prefix wins. `/` is /me; `/privacy` and the like belong to none. */
export function sectionOfPath(path: string, sections: readonly RaidmimicSection[] = RAIDMIMIC_SECTIONS): RaidmimicSection | null {
  const p = norm(path);
  if (p === '/') return sections[0];
  let best: RaidmimicSection | null = null;
  let bestLen = -1;
  for (const s of sections) {
    for (const pre of s.prefixes) {
      if (within(p, pre) && pre.length > bestLen) { best = s; bestLen = pre.length; }
    }
  }
  return best;
}

/** Whether a section page is the current one. The longest matching page wins, so /guilds/new does not also light "Your guilds". */
export function pageIsCurrent(section: RaidmimicSection, page: RaidmimicPage, path: string): boolean {
  const p = norm(path);
  const own = norm(page.href);
  if (!within(p, own)) return false;
  return !section.pages.some(o => o !== page && norm(o.href).length > own.length && within(p, norm(o.href)));
}

/** A guild the signed-in player leads (owner or officer). `guild_id` is the slug in /guilds/<slug>. */
export interface LedGuild { guild_id: string; name: string; role: string }

/** A guild name in a menu: user data, so capped (the hub's own name limit is 40; a menu row is narrower). */
export const MENU_NAME_MAX = 24;
const MENU_LEADS_MAX = 3;
const menuName = (name: string) => {
  const t = String(name ?? '').replace(/\s+/g, ' ').trim();
  return t.length > MENU_NAME_MAX ? `${t.slice(0, MENU_NAME_MAX - 1).trimEnd()}\u2026` : t;
};

/** The sections for one player. No led guilds: the static list, unchanged. A leader's Guild menu drops "For guild leaders"
 *  (the register form) and gains a link to each guild they run. Pure: labels are plain text for React to escape. */
export function sectionsFor(leads: readonly LedGuild[] | null | undefined): readonly RaidmimicSection[] {
  const led = (leads ?? []).filter(l => l && l.guild_id && l.name).slice(0, MENU_LEADS_MAX);
  if (!led.length) return RAIDMIMIC_SECTIONS;
  const yours = RAIDMIMIC_SECTIONS.find(s => s.key === 'guild')!.pages[0];
  const setup = RAIDMIMIC_SECTIONS.find(s => s.key === 'guild')!.pages.find(p => p.href === '/setup')!;
  const per: RaidmimicPage[] = led.length === 1
    ? [
        { label: `Manage ${menuName(led[0].name)}`, href: `/guilds/${encodeURIComponent(led[0].guild_id)}` },
        { label: `${menuName(led[0].name)} settings`, href: `/guilds/${encodeURIComponent(led[0].guild_id)}/settings` },
      ]
    : led.map(l => ({ label: `Manage ${menuName(l.name)}`, href: `/guilds/${encodeURIComponent(l.guild_id)}` }));
  const pages = [yours, ...per, setup, { label: 'Start another guild', href: '/guilds/new' }];
  return RAIDMIMIC_SECTIONS.map(s => (s.key === 'guild' ? { ...s, pages } : s));
}
