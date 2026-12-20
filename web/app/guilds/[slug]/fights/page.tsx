// A hub guild's own fights (the guild lead, 2026-12-18): newest first, for the guild's active members only.
// New page, so it goes live with the [beta] tag. The gate is web/lib/hubFights.ts (the guild page's own check).
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { supabaseServer } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase';
import { discordIdOf } from '@/lib/lockout';
import { isRaidmimicHost } from '@/lib/raidmimicHost';
import { GUILD_SLUG_RX } from '@/lib/hubRegistry';
import { EQMIMIC_ORIGIN } from '@/lib/raidmimicLanding';
import { pageMetadata } from '@/lib/pageMetaData';
import { cleanBossName, fmtDmg, fmtDuration } from '@/lib/format';
import { memberGuild, FREE_PLAN_LINE } from '@/lib/hubFights';
import NewPageTag from '@/components/NewPageTag';
import HostFrame from '@/components/RaidmimicFrame';

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  return { ...(await pageMetadata(`/guilds/${encodeURIComponent(params.slug)}/fights`)), robots: { index: false, follow: false } };
}

export const dynamic = 'force-dynamic';

type Fight = {
  id: string; started_at: string; ended_at: string | null; duration_sec: number | null; is_wipe: boolean | null;
  eqemu_npc_types: { name: string | null } | null;
  encounter_players: { character_name: string; total_damage: number | null }[];
  contributions: { contributor_character: string | null; contributor_discord_id: string | null }[];
};

const CARD = 'rounded-lg border border-border bg-panel p-4';
const when = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

export default async function GuildFightsPage({ params }: { params: { slug: string } }) {
  const slug = params.slug;
  const { data: { user } } = await supabaseServer().auth.getUser();
  if (!user) redirect(`/auth/signin?next=${encodeURIComponent(`/guilds/${slug}/fights`)}`);
  if (!GUILD_SLUG_RX.test(slug)) notFound();
  const onHost = isRaidmimicHost(headers().get('host'));
  const guild = await memberGuild(slug, discordIdOf(user));
  if (!guild) notFound();

  const { data } = await supabaseAdmin()
    .from('encounters')
    .select('id, started_at, ended_at, duration_sec, is_wipe, eqemu_npc_types ( name ), encounter_players ( character_name, total_damage ), contributions ( contributor_character, contributor_discord_id )')
    .eq('guild_id', slug)
    .order('started_at', { ascending: false })
    .limit(50);
  const fights = (data ?? []) as unknown as Fight[];
  const feedbackHref = onHost ? `${EQMIMIC_ORIGIN}/feedback` : '/feedback';

  return (
    <HostFrame onHost={onHost}>
    <div className="mx-auto max-w-3xl px-1 py-2 pb-12">
      <NewPageTag note="New page: your guild's fights." href={feedbackHref} />
      <h1 className="text-2xl text-gold">Fights</h1>
      <p className="mt-1 text-sm text-dim">{guild.display_name}</p>
      {guild.plan === 'commons' && <p className="mt-2 text-xs text-dim">{FREE_PLAN_LINE}</p>}

      {fights.length === 0 ? (
        <p className={`${CARD} mt-4 text-sm text-dim`}>No fights yet. They appear here once a raider&rsquo;s Mimic uploads one.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-dim">
              <tr className="border-b border-border">
                <th className="py-1 pr-3">Fight</th>
                <th className="py-1 pr-3">When</th>
                <th className="py-1 pr-3 text-right">Length</th>
                <th className="py-1 pr-3">Result</th>
                <th className="py-1 pr-3 text-right">Players</th>
                <th className="py-1 pr-3 text-right">Uploaders</th>
                <th className="py-1">Top damage</th>
              </tr>
            </thead>
            <tbody>
              {fights.map(f => {
                const top = [...(f.encounter_players ?? [])].sort((a, b) => (b.total_damage ?? 0) - (a.total_damage ?? 0))[0];
                const uploaders = new Set((f.contributions ?? []).map(c => c.contributor_discord_id || c.contributor_character || '')).size;
                return (
                  <tr key={f.id} className="border-b border-border/30">
                    <td className="py-1 pr-3">
                      <a href={`/guilds/${slug}/fights/${f.id}`} className="inline-flex min-h-11 items-center">{cleanBossName(f.eqemu_npc_types?.name)}</a>
                    </td>
                    <td className="py-1 pr-3 whitespace-nowrap text-dim">{when(f.started_at)}</td>
                    <td className="py-1 pr-3 text-right text-dim">{fmtDuration(f.duration_sec)}</td>
                    <td className={`py-1 pr-3 ${f.ended_at && !f.is_wipe ? 'text-green' : 'text-dim'}`}>{f.ended_at ? (f.is_wipe ? 'Wipe' : 'Killed') : 'Not killed'}</td>
                    <td className="py-1 pr-3 text-right">{f.encounter_players?.length ?? 0}</td>
                    <td className="py-1 pr-3 text-right">{uploaders}</td>
                    <td className="py-1 whitespace-nowrap">{top ? `${top.character_name} ${fmtDmg(top.total_damage)}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-4"><a href={`/guilds/${slug}`} className="inline-flex min-h-11 items-center text-sm">&larr; {guild.display_name}</a></p>
    </div>
    </HostFrame>
  );
}
