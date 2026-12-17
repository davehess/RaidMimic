// /tribunal (was /office, "Pack office"): turns real rows into the scene's workers, release keepers and release parcels.
// Pure, so test/office-data.test.js can run it. Nothing here reads a database.
//
// Feedback: the report's number, category and status (the fields the Discord card shows), plus the
// non-text facts listed at FeedbackRow below. A report's words are private to its submitter and officers
// (/feedback/FB-n): workerFor never reads `message`; reportTexts() hands the page the words for exactly the reports the
// signed-in viewer may open, and the page attaches only those. Status vocabulary is the bot's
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
  /** 'report' = a feedback report; 'release' = what is running at that desk right now (a version). */
  kind?: 'report' | 'release';
  /** The report's own words: set by the page ONLY for a viewer who may open the report (an officer, or its author). */
  text?: string;
  /** Where the release's detail lives (a GitHub release page); reports link to /feedback/FB-n instead. */
  href?: string;
};

// What runs where, read from each component's package.json on main and beta and from the Mimic releases. Any value can be
// missing (a fetch failed); a missing one is simply not drawn.
export type Versions = {
  bot?: string; web?: string; agent?: string; bristlebane?: string;   // main
  webBeta?: string; agentBeta?: string;                                // beta
  mimicStable?: string; mimicBeta?: string;                            // releases
  zealBuilds?: { name: string; tag: string }[];                        // the Zeal fork's newest test builds, newest first
};

const VER_RX = /^[0-9][0-9A-Za-z.\-+]{0,40}$/;
const RELEASES = 'https://github.com/davehess/raidmimic/releases/tag/';

// The beta, main · live, Tower and fork desks were empty whenever no report sat there (the guild lead, 2026-12-17:
// "Nothing is on beta or live in the office and the tower"). Each running thing now stands at its desk as a keeper.
export function releaseKeepers(v: Versions): OfficeWorker[] {
  const out: OfficeWorker[] = [];
  const add = (desk: DeskId, st: OfficeStatus, name: string, ver: string | undefined, where: string, href?: string) => {
    if (!ver || !VER_RX.test(ver)) return;
    out.push({
      id: `rel-${desk}-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`, desk, st, kind: 'release',
      title: `${name} ${ver}`, detail: where, say: `${name} ${ver}: ${desk === 'beta' ? 'on beta' : 'running'}`,
      facts: [], history: [], href,
    });
  };
  add('beta', 'ok', 'Mimic', v.mimicBeta, 'The Mimic beta channel. Beta testers update to it.', v.mimicBeta ? `${RELEASES}v${v.mimicBeta}` : undefined);
  add('beta', 'ok', 'Agent', v.agentBeta, 'The log reader inside the Mimic beta.');
  add('beta', 'ok', 'Web', v.webBeta, 'The website at b.wolfpack.quest.', 'https://b.wolfpack.quest/');
  add('main', 'ship', 'Bot', v.bot, 'The Discord bot and its API, live on Railway.');
  add('main', 'ship', 'Web', v.web, 'wolfpack.quest, live on Vercel.', 'https://wolfpack.quest/roadmap');
  add('main', 'ship', 'Mimic', v.mimicStable, 'Mimic stable. Everyone updates to it.', v.mimicStable ? `${RELEASES}v${v.mimicStable}` : undefined);
  add('main', 'ship', 'Agent', v.agent, 'The log reader inside Mimic stable.');
  add('tower', 'ship', 'Bristlebane', v.bristlebane, 'The raid-voice bot, running on Tower.');
  for (const b of (v.zealBuilds ?? []).slice(0, 3)) {
    if (!/^[A-Za-z0-9][A-Za-z0-9 ()._-]{0,60}$/.test(b.name) || !/^[A-Za-z0-9._-]{1,80}$/.test(b.tag)) continue;
    out.push({
      id: `rel-fork-${b.tag}`, desk: 'fork', st: 'ok', kind: 'release', title: `Zeal ${b.name}`,
      detail: 'A test build of our Zeal fork, for testers to try before it goes upstream.', say: `Zeal ${b.name}: in test`,
      facts: [], history: [], href: `https://github.com/davehess/Zeal/releases/tag/${b.tag}`,
    });
  }
  return out;
}

export type ZealReleaseRow = { tag_name: string; name: string | null; draft: boolean; published_at: string | null };
// The fork's test builds are rolling releases tagged `test-<branch>-build`; newest published first.
export function zealBuilds(rows: ZealReleaseRow[], max = 3): { name: string; tag: string }[] {
  return rows
    .filter(r => !r.draft && /^test-.+-build$/.test(r.tag_name))
    .sort((a, b) => (b.published_at || '').localeCompare(a.published_at || ''))
    .slice(0, max)
    .map(r => ({ tag: r.tag_name, name: r.tag_name.replace(/^test-/, '').replace(/-build$/, '') }));
}

// The newest stable and the newest `-beta.N` Mimic tag, from the same release list the queue reads.
export function mimicHeads(releases: ReleaseRow[]): { stable?: string; beta?: string } {
  const ps = releaseParcels(releases, 30);
  return { stable: ps.find(p => p.kind === 'stable')?.tag, beta: ps.find(p => p.kind === 'beta')?.tag };
}

// A report's words for the detail panel, kept only where canOpen says this viewer may read them (the same rule as
// /feedback/FB-n: its author or an officer). The web form's prefix is a source marker, not part of the report.
export function reportTexts(
  rows: { ref: number; message: string | null; submitter_discord_id: string | null }[],
  canOpen: (submitter: string | null) => boolean,
): Map<number, string> {
  const out = new Map<number, string>();
  for (const r of rows) {
    if (!r.message || !canOpen(r.submitter_discord_id)) continue;
    out.set(r.ref, r.message.replace(/^\[from wolfpack\.quest\]\s*/, '').slice(0, 2000));
  }
  return out;
}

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
    kind: 'report' as const, id: `FB-${r.ref}`, title: `FB-${r.ref} · ${kindOf(r.category)}`, detail: `${words.label}. ${words.detail}`, say: `FB-${r.ref}: ${words.label.toLowerCase()}`,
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
