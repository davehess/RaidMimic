// The raidmimic landing's story stage (the default page since the guild lead picked C, 2026-11-01): the one place its timeline and words
// live (the guild lead, 2026-11-01: "underwhelming ... the video ... started as the primary view ... menus appear as the
// video progresses ... way less wordy, less of the same pictures ... start for free, unlock pro with guild or individual plan").
// Pure data and pure functions, so test/raidmimic-landing-variants.test.js runs the real thing.

// ─── The story's timeline ───────────────────────────────────────────────────────────────────────────
// Measured on story-720.mp4 (81.5 s) frame by frame at 0.2 s steps, 2026-11-01. Re-measure if the video is re-cut. Change
// them HERE and nowhere else: the stage reads this one object.
export const STORY_CUES = {
  mimicIcon: 10.8,  // the chest has become the mimic (grin done, "Hi! I'm Raid Mimic!"): the icon appears top-left
  overlays: 23.0,   // the first overlay comes out of its mouth: the top menu appears
  calls: 29.3,      // the player's calls turn the fight
  loot: 49.4,       // the loot card appears
  hail: 61.0,       // "hail the Projection for your flags"
  end: 81.5,        // the story is over: the video dims and the sign-up card appears
} as const;
export type StoryCues = { [K in keyof typeof STORY_CUES]: number };

/** The feature marks that fade in around the picture as the story reaches their moment (the guild lead, 2026-11-01: "slowly
 *  add the logos as we go into the video"). `cue` names the STORY_CUES key each one waits for; `icon` names a drawing in
 *  web/app/raidmimic/_landing/FeatureIcons.tsx. Listed in story order: the test holds that. */
export type MarkId = 'overlays' | 'calls' | 'loot' | 'hail';
export interface Mark { id: MarkId; label: string; cue: keyof StoryCues; icon: 'damage' | 'timers' | 'loot' | 'hail' }
export const MARKS: readonly Mark[] = [
  { id: 'overlays', label: 'Overlays', cue: 'overlays', icon: 'damage' },
  { id: 'calls', label: 'Calls', cue: 'calls', icon: 'timers' },
  { id: 'loot', label: 'Loot', cue: 'loot', icon: 'loot' },
  { id: 'hail', label: 'Hail', cue: 'hail', icon: 'hail' },
];
/** Which marks are on screen at `t` seconds: those whose moment has passed. `all` shows every one. */
export function marksAt(t: number, all = false, cues: StoryCues = STORY_CUES, marks: readonly Mark[] = MARKS): MarkId[] {
  const x = Number.isFinite(t) ? t : 0;
  return marks.filter(m => all || x >= cues[m.cue]).map(m => m.id);
}

/** What the page chrome shows at time `t` seconds into the story. `all` (skip, reduced motion) shows everything at once. */
export interface Reveal { icon: boolean; menu: boolean; end: boolean; marks: MarkId[] }
export function revealAt(t: number, all = false, cues: StoryCues = STORY_CUES): Reveal {
  if (all) return { icon: true, menu: true, end: true, marks: marksAt(0, true, cues) };
  const x = Number.isFinite(t) ? t : 0;
  return { icon: x >= cues.mimicIcon, menu: x >= cues.overlays, end: x >= cues.end, marks: marksAt(x, false, cues) };
}
export const sameReveal = (a: Reveal, b: Reveal) =>
  a.icon === b.icon && a.menu === b.menu && a.end === b.end && a.marks.join() === b.marks.join();

// ─── Features (one picture and one sentence each) ──────────────────────────────────────────────
// The pictures are plain strings, not imports: a file that is not on disk yet is a 404 in a preview, never a failed build.
// `chip` marks a promise: anything not built yet says "coming" (CLAUDE.md, honesty rule; web/lib/raidmimicLanding.ts COMING).
export type FeatureId = 'canvas' | 'chchain' | 'studio' | 'sync' | 'replay' | 'zeal';
// `top`: crop a tall picture from its top edge instead of its middle (the Zeal settings capture is nearly square).
// `links`: the outside projects a block installs or builds on, credited by their own repos.
export interface Feature { id: FeatureId; name: string; line: string; img: string; alt: string; chip?: string; top?: boolean;
  links?: readonly { label: string; href: string }[] }
const SHOTS = '/raidmimic/shots';
export const FEATURES: readonly Feature[] = [
  { id: 'canvas', name: 'Canvas & builder', line: 'Standard overlays on one canvas, or build your own.',
    img: `${SHOTS}/canvas-overlays.webp`,
    alt: 'The Mimic canvas: the standard overlays (damage, target debuffs, timers) laid out on one screen over the game.' },
  // The guild lead, 2026-11-16 (card rm-home-story, extra "chchain-side"): the CH chain belongs on the player side.
  { id: 'chchain', name: 'CH chain', line: 'The Complete Heal rotation on the tank, with a late-heal warning.',
    img: `${SHOTS}/ch-chain.webp`, top: true,
    alt: 'The CH Chain overlay for a tank: a gap warning, four numbered cleric slots each with mana and a cast bar, and a countdown to the next slot.' },
  { id: 'studio', name: 'UI Studio', line: 'Design your EverQuest UI once, keep every version.',
    img: `${SHOTS}/ui-studio.webp`,
    alt: 'UI Studio: a layout of the game window being arranged, with the list of saved versions beside it.' },
  { id: 'sync', name: 'Sync', line: 'Your layouts and backups follow you to every PC.', chip: 'Cloud backup is coming',
    img: `${SHOTS}/sync.webp`,
    alt: 'Two computers showing the same overlay layout.' },
  { id: 'replay', name: 'Replay & spectator', line: 'Watch the raid back, or live, with you highlighted.',
    img: `${SHOTS}/replay.webp`,
    alt: 'The replay board: a raid night as a timeline of fights, with the raiders moving on the map.' },
  // The guild lead, 2026-11-01: "add this into the preso" (Mimic Settings, the Zeal and custom UI pack updater).
  // The guild lead, 2026-12-03: show the spot to add other repos, with testing/zeal as the example, and link the projects
  // Mimic installs from. testing/zeal is an example only (no such repo), so it is not linked.
  { id: 'zeal', name: 'Zeal & UI packs', line: 'Zeal, your UI pack and any Zeal repo you watch, kept current.',
    img: `${SHOTS}/zeal.webp`, top: true,
    alt: 'Mimic Settings, Zeal: the latest Zeal release picked, a watch list with testing/zeal typed in to follow another Zeal build, a button to check for the latest, and update notices.',
    links: [
      { label: 'Zeal', href: 'https://github.com/CoastalRedwood/Zeal' },
      { label: 'Nillipuss UI 1080p', href: 'https://github.com/NilliP/NillipussUI_1080p' },
      { label: 'Nillipuss UI 1440p', href: 'https://github.com/NilliP/NillipussUI_1440p' },
    ] },
];
export const featureById = (id: FeatureId): Feature => {
  const f = FEATURES.find(x => x.id === id);
  if (!f) throw new Error(`raidmimic story: no feature "${id}"`);
  return f;
};

// ─── What you get, and who runs it ──────────────────────────────────────────────────────────────────
// Nothing is sold (the guild lead, 2026-12-24: "we're never going to make a profit with RaidMimic on Quarm ... host it
// yourself if you want your guilds website, but the combo party/raid thing we'll do as a service right now"). Two things:
// Raid Mimic (the app, plus live group and raid sharing run by us) and a guild's own site, which the guild runs itself.
// Sharing carries no spawn ids yet, so no sentence here may say it does.
export interface Tier { id: 'free' | 'selfhost'; name: string; price: string; note: string; tone: 'green' | 'blue'; points: string[] }
export const TIERS = (): Tier[] => [
  { id: 'free', name: 'Raid Mimic', price: '$0', note: 'No account needed for the overlays.', tone: 'green',
    points: ['The overlays, triggers and your own parses', 'Live group and raid sharing with others running Mimic, on any guild', 'Sharing is a free service we run for the server, for now', 'Your PoP flags and boss kills, synced'] },
  { id: 'selfhost', name: 'Your own guild site', price: 'Free', note: 'Run it yourself. Open source (AGPL-3.0-or-later).', tone: 'blue',
    points: ["Your guild's own website, Discord bot and raid history", 'Raid review, merged parses, replay and Command Center', 'You run it, so your hosting provider bills you', 'Not turnkey yet: about a day to set up'] },
];

/** The page's gold button (the same classes as Parts.tsx PRIMARY_BTN), for the client stages that cannot import Parts. */
export const GOLD_BTN =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-gold bg-gold px-4 py-2 text-sm font-semibold text-[#1a1206] no-underline transition-colors hover:bg-[#e0a92c] hover:no-underline disabled:opacity-60 motion-reduce:transition-none';

// ─── Raid management: the guild side, one line each, no pictures ────────────────────────────────────
// The guild lead, 2026-11-01: "we gotta mention the good stuff. Raid threads, integration into opendkp, zeal, quest help.
// announcements in guild, so raid management". Each line is a feature that runs for Wolf Pack today (docs/HOW-ITS-BUILT.md:
// expansion-thread boards, OpenDKP sync + bidding, quest scripts + /pop flags, raid info posts, the Command Center, the
// route planner); another guild gets it by running the platform itself, which the line under the heading says. Zeal has its own block.
export interface MgmtItem { id: string; icon: string; name: string; line: string }
export const RAID_MGMT: readonly MgmtItem[] = [
  { id: 'threads', icon: '🧵', name: 'Raid threads', line: 'Boss timers, kill cards and spawn alerts in your Discord.' },
  { id: 'dkp', icon: '💰', name: 'OpenDKP', line: 'Ticks, loot bids and results kept in step with OpenDKP.' },
  { id: 'quests', icon: '📜', name: 'Quest help', line: 'Flags, event loot, and which quests want the item you hold.' },
  { id: 'announce', icon: '📣', name: 'Announcements', line: 'Raid info and pre-raid checklists posted for you.' },
  { id: 'command', icon: '🎯', name: 'Command Center', line: 'Signups, comp and attendance on one officer board.' },
  { id: 'routes', icon: '🗺️', name: 'Route planner', line: 'Plan the path through a zone, floor by floor.' },
];
export const RAID_MGMT_HEAD = { id: 'raid-management', title: 'Raid management', chip: 'Runs for one guild today. Run it yourself to have it for yours.' } as const;

// ─── Words ──────────────────────────────────────────────────────────────────────────────────────────
export const STORY_WORDS = {
  brand: 'Raid Mimic',
  signUp: 'Sign up with Discord',
  signIn: 'Sign in',
  startFree: 'Free, with live group and raid sharing',
  selfHost: 'Read the self-hosting guide',
  // The story video was made with AI animation tools; the page says so in a quiet caption (checklist: label AI-generated content).
  aiLabel: 'Animated with AI tools',
  skip: 'Skip',
  hide: 'Hide',
  setup: 'Set it up',
  show: 'Show the story',
  again: 'Watch again',
  soundOn: 'Sound on',
  soundOff: 'Sound off',
  ccOn: 'Captions on',
  ccOff: 'Captions off',
  scroll: 'See what you get',
  menu: [
    { label: 'What you get', href: '#features' },
    { label: 'For guilds', href: '#raid-management' },
    { label: 'What it costs', href: '#pricing' },
  ],
  featuresTitle: 'What you get',
  pricingTitle: 'It is free',
  pricingLead: 'Mimic and live sharing cost nothing. A guild website you run yourself.',
  after: '/guilds',
} as const;

/** Every sentence the story stage adds, for the sweeps in test/raidmimic-landing-variants.test.js. */
export const STORY_TEXT = [STORY_WORDS, FEATURES, TIERS(), MARKS, RAID_MGMT, RAID_MGMT_HEAD];
