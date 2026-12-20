// /tribunal (was /office, "Pack office"; renamed by the guild lead, 2026-12-17): the guild's work as a dungeon. [beta]
//
// Members only (same gate as /raid: signed in, then a current guild member). Live where real data exists:
//   - workers = feedback reports: number, category, status, filed/seen dates, app and version, and the bot's own dated
//     history lines (officeData.ts reduces `notes` to those on the server). A report's WORDS reach the page only for a
//     viewer who may open that report (an officer, or the person who filed it: the /feedback/FB-n rule, canOpenReport);
//     the submitter's id is used for that check on the server and never sent;
//   - keepers = what runs at the beta, main · live, Tower and fork desks: each component's package.json on main and beta,
//     the Mimic releases and the Zeal fork's test builds, all from GitHub, cached 5 minutes;
//   - the release queue = the newest stable and `-beta.N` Mimic releases, in the lair after the Tribunal;
//   - the Tribunal verdicts have no data store: web/lib/officeTribunal.ts, typed in by hand.
// Reads select only the columns the scene needs, four rows per desk at most.
import { redirect } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase';
import { supabaseServer } from '@/lib/supabase-server';
import { requireMember } from '@/lib/member';
import { GUILD_TAG } from '@/lib/guild';
import { canOpenReport } from '@/lib/feedbackReport';
import NewPageTag from '@/components/NewPageTag';
import {
  feedbackWorkers, mimicHeads, releaseKeepers, releaseParcels, reportTexts, zealBuilds,
  type FeedbackRow, type ReleaseRow, type Versions, type ZealReleaseRow,
} from '@/lib/officeData';
import { TRIBUNAL_CASES } from '@/lib/officeTribunal';
import { loadViewer } from '../feedback/[ref]/access';
import OfficeSceneIso from './OfficeSceneIso';
import CaseFiles from './CaseFiles';

export const metadata = {
  title: '[beta] Tribunal',
  description: 'The guild’s work as a dungeon: reports at their desks, every change judged by six trials, then the release queue, the boss fight and the shipped features together.',
};

export const dynamic = 'force-dynamic';

const GH = 'https://api.github.com/repos/davehess';
const RAW = 'https://raw.githubusercontent.com/davehess/RaidMimic';
const cached = { next: { revalidate: 300 } } as const;

async function getJson<T>(url: string, gh = false): Promise<T | null> {
  try {
    const res = await fetch(url, gh ? { ...cached, headers: { Accept: 'application/vnd.github+json' } } : cached);
    return res.ok ? ((await res.json()) as T) : null;
  } catch { return null; }
}
const version = async (branch: string, path: string) => (await getJson<{ version?: string }>(`${RAW}/${branch}/${path}`))?.version;

async function loadReports(): Promise<FeedbackRow[]> {
  try {
    const db = supabaseAdmin();
    const q = (statuses: string[]) => db.from('feedback').select('ref, category, status, submitted_at, acked_at, client, client_version, platform, notes').eq('guild_id', GUILD_TAG).in('status', statuses).order('ref', { ascending: false }).limit(4);
    const [open, beta, done] = await Promise.all([q(['new', 'acked', 'scoped']), q(['on_beta']), q(['addressed'])]);
    return [...(open.data ?? []), ...(beta.data ?? []), ...(done.data ?? [])] as FeedbackRow[];
  } catch { return []; }
}

// The words of the shown reports this viewer may open. One read for the shown refs only; officers get every one,
// anyone else only reports they filed.
async function loadTexts(refs: number[], viewer: { discordId: string | null; officer: boolean } | null): Promise<Map<number, string>> {
  if (!viewer || !refs.length) return new Map();
  try {
    const { data } = await supabaseAdmin().from('feedback').select('ref, message, submitter_discord_id').eq('guild_id', GUILD_TAG).in('ref', refs);
    return reportTexts((data ?? []) as { ref: number; message: string | null; submitter_discord_id: string | null }[],
      submitter => canOpenReport(viewer.discordId, submitter, viewer.officer));
  } catch { return new Map(); }
}

export default async function TribunalPage({ searchParams }: { searchParams?: { v?: string; party?: string } }) {
  // The membership gate runs before any read (test/web-member-gate.test.js); the viewer's officer flag and Discord id after.
  const { data: { user } } = await supabaseServer().auth.getUser();
  if (!user) redirect('/auth/signin?next=/tribunal');
  await requireMember(user.id);
  const viewer = await loadViewer();
  if (!viewer) redirect('/auth/signin?next=/tribunal');

  const [rows, releases, zeal, bot, web, agent, bristlebane, webBeta, agentBeta] = await Promise.all([
    loadReports(),
    getJson<ReleaseRow[]>(`${GH}/raidmimic/releases?per_page=30`, true),
    getJson<ZealReleaseRow[]>(`${GH}/Zeal/releases?per_page=30`, true),
    version('main', 'package.json'),
    version('main', 'web/package.json'),
    version('main', 'packages/wolfpack-logsync/package.json'),
    version('main', 'apps/bristlebane/package.json'),
    version('beta', 'web/package.json'),
    version('beta', 'packages/wolfpack-logsync/package.json'),
  ]);
  const rel = Array.isArray(releases) ? releases : [];
  const heads = mimicHeads(rel);
  const versions: Versions = {
    bot, web, agent, bristlebane,
    webBeta, agentBeta, mimicStable: heads.stable, mimicBeta: heads.beta,
    zealBuilds: zealBuilds(Array.isArray(zeal) ? zeal : []),
  };

  const reports = feedbackWorkers(rows);
  const texts = await loadTexts(rows.map(r => r.ref), viewer);
  for (const w of reports) {
    const t = texts.get(Number(w.id.slice(3)));
    if (t) w.text = t;
  }
  const workers = [...reports, ...releaseKeepers(versions)];
  const parcels = releaseParcels(rel);
  const waiting = reports.filter(w => w.st === 'wait').length;
  const onBeta = reports.filter(w => w.desk === 'beta').length;
  const board: [string, string] = [`${waiting} waiting · ${onBeta} on beta`, 'feedback reports, newest first'];

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <NewPageTag note="A work-in-progress scene, still being shaped." />
      <div>
        <h1 className="text-2xl text-gold">Tribunal</h1>
        <p className="text-sm text-dim mt-1">Reports work at their desks; each desk shows what runs there. A change climbs to the Tribunal, waits in the release queue, then fights its release, with its party or alone if it is big. The winners stand together in the victors&apos; hall. Click a worker.</p>
      </div>
      <div>
        <OfficeSceneIso workers={workers} parcels={parcels} board={board} cases={TRIBUNAL_CASES} party={searchParams?.party} />
      </div>
      {(searchParams?.v === 'b' || searchParams?.v === 'c') && <CaseFiles cases={TRIBUNAL_CASES} variant={searchParams.v} />}
      <p className="text-xs text-dim">
        Verdicts are typed in by hand (snapshot of 2026-12-20). Reports, versions and releases are live.
        {viewer.officer ? ' As an officer you see each report’s words.' : ' You see the words of reports you filed.'}
      </p>
    </div>
  );
}
