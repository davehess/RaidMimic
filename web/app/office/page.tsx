// /office: "Pack office", a small life-sim style scene of the guild's work in progress. [beta]
//
// Members only (same gate as /raid: signed in, then a current guild member). Live where real data exists:
//   - workers = feedback reports: number, category, status, filed/seen dates, app and version, and the bot's
//     own dated history lines (officeData.ts reduces `notes` to those on the server). Never `message` or the
//     submitter: a report's words are private to its submitter and officers, see /feedback/FB-n;
//   - the release queue = the newest stable and `-beta.N` Mimic releases from GitHub, cached 5 minutes;
//   - the Tribunal verdicts have no data store: web/lib/officeTribunal.ts, typed in by hand.
// Reads select only the columns the scene needs, four rows per desk at most.
import { redirect } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase';
import { supabaseServer } from '@/lib/supabase-server';
import { requireMember } from '@/lib/member';
import { GUILD_TAG } from '@/lib/guild';
import NewPageTag from '@/components/NewPageTag';
import { feedbackWorkers, releaseParcels, type FeedbackRow, type OfficeParcel, type ReleaseRow } from '@/lib/officeData';
import { TRIBUNAL_CASES } from '@/lib/officeTribunal';
import OfficeScene from './OfficeScene';
import OfficeSceneIso from './OfficeSceneIso';
import TribunalArena from './TribunalArena';
import { CAMP, DUNGEON } from './officeThemes';
import { CAMP_ARENA, DUNGEON_ARENA } from './tribunalThemes';

export const metadata = {
  title: '[beta] Pack office',
  description: 'A small life-sim scene of the guild\'s work in progress: reports at their desks, releases in the queue, and the Tribunal.',
};

export const dynamic = 'force-dynamic';

const RELEASES_URL = 'https://api.github.com/repos/davehess/raidmimic/releases?per_page=30';

async function loadParcels(): Promise<OfficeParcel[]> {
  try {
    const res = await fetch(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json' }, next: { revalidate: 300 } });
    if (!res.ok) return [];
    const rel = (await res.json()) as ReleaseRow[];
    return releaseParcels(Array.isArray(rel) ? rel : []);
  } catch { return []; }
}

async function loadReports(): Promise<FeedbackRow[]> {
  try {
    const db = supabaseAdmin();
    const q = (statuses: string[]) => db.from('feedback').select('ref, category, status, submitted_at, acked_at, client, client_version, platform, notes').eq('guild_id', GUILD_TAG).in('status', statuses).order('ref', { ascending: false }).limit(4);
    const [open, beta, done] = await Promise.all([q(['new', 'acked', 'scoped']), q(['on_beta']), q(['addressed'])]);
    return [...(open.data ?? []), ...(beta.data ?? []), ...(done.data ?? [])] as FeedbackRow[];
  } catch { return []; }
}

export default async function OfficePage({ searchParams }: { searchParams?: { v?: string } }) {
  const { data: { user } } = await supabaseServer().auth.getUser();
  if (!user) redirect('/auth/signin?next=/office');
  await requireMember(user.id);

  const [rows, parcels] = await Promise.all([loadReports(), loadParcels()]);
  const workers = feedbackWorkers(rows);
  const waiting = workers.filter(w => w.st === 'wait').length;
  const onBeta = workers.filter(w => w.desk === 'beta').length;

  const sceneProps = { workers, parcels, board: [`${waiting} waiting · ${onBeta} on beta`, 'feedback reports, newest first'] as [string, string] };
  // No ?v= stays the flat scene; ?v=b is the isometric office; ?v=c the dungeon hall and ?v=d the open-air camp, each
  // with a Tribunal drawn in the same setting.
  const v = searchParams?.v;
  const scene = v === 'c' ? <OfficeSceneIso {...sceneProps} theme={DUNGEON} />
    : v === 'd' ? <OfficeSceneIso {...sceneProps} theme={CAMP} />
    : v === 'b' ? <OfficeSceneIso {...sceneProps} />
    : <OfficeScene {...sceneProps} />;
  const arena = v === 'c' ? DUNGEON_ARENA : v === 'd' ? CAMP_ARENA : undefined;

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <NewPageTag note="A work-in-progress scene, still being shaped." />
      <div>
        <h1 className="text-2xl text-gold">Pack office</h1>
        <p className="text-sm text-dim mt-1">Reports at their desks, releases by the door, the GM doing rounds. Click a worker.</p>
      </div>
      {scene}
      <div>
        <h2 className="text-xl text-gold">The Tribunal, then the boss</h2>
        <p className="text-sm text-dim mt-1">Each change stands before the six judges. Pass them all and it fights a boss; a big feature goes in as a champion.</p>
      </div>
      <TribunalArena cases={TRIBUNAL_CASES} theme={arena} />
      <p className="text-xs text-dim">Verdicts are typed in by hand (snapshot of 2026-12-17). Reports and releases are live.</p>
    </div>
  );
}
