// "Free to start": what the raidmimic.com onboarding pages say about cost before anyone sets anything up (the guild
// lead, 2026-11-02: "talk about planned pricing to start ... so it stays free to start"; 2026-12-24: nothing is sold).
// Shown on /raidmimic/setup and /guilds/new as a preview on beta (?v=b short, ?v=c table); with no ?v= the pages stay
// as production shows them.

export type StartFreeVariant = 'b' | 'c';
export function startFreeVariant(v: string | undefined): StartFreeVariant | null {
  return v === 'b' || v === 'c' ? v : null;
}

export const START_FREE = {
  chip: 'Free to start',
  lead: 'Setting up Mimic or starting a guild costs nothing, and nothing asks for a card.',
  free: 'Raid Mimic is free: the overlays, triggers, the meter on your own PC, your flags and kills synced, and live group and raid sharing, a service we run for the server, for now.',
  own: 'For your guild’s own website, bot and history, run it yourself: the code is open source and free.',
  promise: 'Nothing is sold.',
  more: 'See what is free',
  tableTitle: 'What we run, and what you run',
  tableLead: 'Both are free.',
} as const;

export interface CostRow { what: string; gives: string }
export const FREE_ROWS: readonly CostRow[] = [
  { what: 'Overlays, triggers, the meter on your PC', gives: 'Runs on your own PC, no account needed.' },
  { what: 'Live group and raid sharing', gives: 'Numbers and timers shared between people running Mimic, on any guild.' },
  { what: 'PoP flags and boss kills, synced', gives: 'Your flags and kills follow you.' },
];
export const OWN_ROWS: readonly CostRow[] = [
  { what: 'Your guild’s own website and Discord bot', gives: 'Raid pages, parses and character pages under your guild’s name.' },
  { what: 'Your guild’s history', gives: 'Raid reviews, merged parses and replays, kept as long as you choose.' },
  { what: 'Your own hosting', gives: 'Your provider bills you, and it takes about a day to set up today.' },
];
