// /office ("Pack office"): turns real rows into the scene's workers and release parcels. Pure, so
// test/office-data.test.js can run it. Nothing here reads a database.
//
// Feedback: the report's number, category and status (the fields the Discord card shows), plus the
// non-text facts listed at FeedbackRow below. A report's words are private to its submitter and
// officers (/feedback/FB-n), so `message` is never read and never reaches this page. Status vocabulary is the bot's
// (utils/feedbackRefs.js STAGE): new, acked, scoped, on_beta, addressed, wont_fix, duplicate.

import { historyOf, statusWords, type HistoryLine } from './feedbackReport';

export type OfficeStatus = 'ok' | 'wait' | 'block' | 'ship';
export type DeskId = 'beta' | 'main' | 'tower' | 'fork' | 'desk' | 'ship';

// The detail panel's extra fields (the guild lead, 2026-12-17: "should get more detail than this") are the ones that carry
// no submitter's words: when it was filed, from which app and version, when an officer first saw it, and the bot's own
// dated "On beta" / "Implemented" lines. `notes` is read ONLY through historyOf(), which keeps those bot lines and drops
// anything an officer typed, and that filtering happens here on the server; the raw column never reaches the browser.
export type FeedbackRow = {
  ref: number; category: string | null; status: string | null;
  submitted_at?: string | null; acked_at?: string | null; client?: string | null; client_version?: string | null;
  platform?: string | null; notes?: string | null;
};
export type OfficeWorker = {
  id: string; desk: DeskId; st: OfficeStatus; title: string; detail: string; say: string;
  facts: string[]; history: HistoryLine[];
};

const CLIENT: Record<string, string> = { mimic: 'Mimic', web: 'the website', agent: 'the log reader', discord: 'Discord' };
const PLATFORM: Record<string, string> = { win32: 'Windows', linux: 'Linux', darwin: 'Mac' };
const day = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }) : null;
};

export function workerFacts(r: FeedbackRow, now = Date.now()): string[] {
  const out: string[] = [];
  const filed = day(r.submitted_at);
  if (filed) {
    const app = r.client ? (CLIENT[r.client] ?? 'another app') : null;
    const ver = r.client_version && /^[0-9][0-9A-Za-z.\-]{0,40}$/.test(r.client_version) ? ` ${r.client_version}` : '';
    const os = r.platform && PLATFORM[r.platform] ? ` on ${PLATFORM[r.platform]}` : '';
    out.push(`Filed ${filed}${app ? ` from ${app}${ver}${os}` : ''}`);
  }
  const seen = day(r.acked_at);
  if (seen) out.push(`Seen by an officer ${seen}`);
  const s = r.status ?? 'new';
  if (OPEN.has(s) && r.submitted_at) {
    const days = Math.floor((now - Date.parse(r.submitted_at)) / 86_400_000);
    if (days >= 1) out.push(`Open ${days} day${days === 1 ? '' : 's'}`);
  }
  return out;
}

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
  const base = {
    id: `FB-${r.ref}`, title: `FB-${r.ref} · ${kindOf(r.category)}`, detail: `${words.label}. ${words.detail}`, say: `FB-${r.ref}: ${words.label.toLowerCase()}`,
    facts: workerFacts(r), history: historyOf(r.notes),
  };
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
