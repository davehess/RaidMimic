// /office ("Pack office"): turns real rows into the scene's workers and release parcels. Pure, so
// test/office-data.test.js can run it. Nothing here reads a database.
//
// Feedback: only the report's number, category and status are used, the same three fields the Discord
// card (lib/pageMeta.ts feedbackMeta) already shows. A report's words are private to its submitter and
// officers (/feedback/FB-n), so they never reach this page. Status vocabulary is the bot's
// (utils/feedbackRefs.js STAGE): new, acked, scoped, on_beta, addressed, wont_fix, duplicate.

import { statusWords } from './feedbackReport';

export type OfficeStatus = 'ok' | 'wait' | 'block' | 'ship';
export type DeskId = 'beta' | 'main' | 'tower' | 'fork' | 'desk' | 'ship';

export type FeedbackRow = { ref: number; category: string | null; status: string | null };
export type OfficeWorker = { id: string; desk: DeskId; st: OfficeStatus; title: string; detail: string; say: string };

export type ReleaseRow = {
  tag_name: string;
  prerelease: boolean;
  draft: boolean;
  published_at: string | null;
  assets: { name: string }[];
};
export type OfficeParcel = { tag: string; kind: 'stable' | 'beta' };

const KIND: Record<string, string> = { bug: 'Bug', idea: 'Idea', praise: 'Praise', other: 'Other' };
const kindOf = (c: string | null) => KIND[c ?? ''] ?? 'Feedback';

// Closed statuses (won't fix, duplicate) are not work; they never appear.
const OPEN = new Set(['new', 'acked', 'scoped']);

export function workerFor(r: FeedbackRow): OfficeWorker | null {
  const s = r.status ?? 'new';
  const words = statusWords(s);
  const base = { id: `FB-${r.ref}`, title: `FB-${r.ref} · ${kindOf(r.category)}`, detail: `${words.label}. ${words.detail}`, say: `FB-${r.ref}: ${words.label.toLowerCase()}` };
  if (s === 'on_beta') return { ...base, desk: 'beta', st: 'ok' };
  if (s === 'addressed') return { ...base, desk: 'ship', st: 'ship' };
  if (OPEN.has(s) || !['wont_fix', 'duplicate'].includes(s)) return { ...base, desk: 'desk', st: 'wait' };
  return null;
}

// At most `cap` per desk so the desks stay readable; the caller passes rows newest first.
export function feedbackWorkers(rows: FeedbackRow[], cap = 4): OfficeWorker[] {
  const per: Record<string, number> = {};
  const out: OfficeWorker[] = [];
  for (const r of rows) {
    const w = workerFor(r);
    if (!w) continue;
    per[w.desk] = (per[w.desk] ?? 0) + 1;
    if (per[w.desk] <= cap) out.push(w);
  }
  return out;
}

const SETUP_RX = /^(?:raid|wolf-pack)-mimic-setup-.*\.exe$/i;

// Newest first. A stable release or a `-beta.N` tag only: the alpha, Windows 7 and Linux builds are
// prereleases too, and are not the beta (CLAUDE.md "Mimic release channels").
export function releaseParcels(releases: ReleaseRow[], max = 4): OfficeParcel[] {
  return releases
    .filter(r => !r.draft && r.assets.some(a => SETUP_RX.test(a.name)))
    .filter(r => (r.prerelease ? /-beta\.\d+$/.test(r.tag_name) : true))
    .sort((a, b) => (b.published_at || '').localeCompare(a.published_at || ''))
    .slice(0, max)
    .map(r => ({ tag: r.tag_name.replace(/^v/, ''), kind: r.prerelease ? 'beta' : 'stable' }));
}
