// One fight of a hub guild: the merged player table and who uploaded it. Same gate as the list
// (web/lib/hubFights.ts), and the fight must belong to this guild_id.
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

export async function generateMetadata({ params }: { params: { slug: string; id: string } }): Promise<Metadata> {
  return { ...(await pageMetadata(`/guilds/${encodeURIComponent(params.slug)}/fights/${encodeURIComponent(params.id)}`)), robots: { index: false, follow: false } };
}

export const dynamic = 'force-dynamic';

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CARD = 'rounded-lg border border-border bg-panel p-4';
const when = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

export default async function GuildFightPage({ params }: { params: { slug: string; id: string } }) {
  const { slug, id } = params;
  const { data: { user } } = await supabaseServer().auth.getUser();
  if (!user) redirect(`/auth/signin?next=${encodeURIComponent(`/guilds/${slug}/fights/${id}`)}`);
  if (!GUILD_SLUG_RX.test(slug) || !UUID_RX.test(id)) notFound();
  const onHost = isRaidmimicHost(headers().get('host'));
  const guild = await memberGuild(slug, discordIdOf(user));
  if (!guild) notFound();

  const admin = supabaseAdmin();
  const { data: enc } = await admin
    .from('encounters')
    .select('id, started_at, ended_at, duration_sec, is_wipe, total_damage, eqemu_npc_types ( name ), encounter_players ( character_name, total_damage, dps )')
    .eq('id', id)
    .eq('guild_id', slug)
    .maybeSingle();
  if (!enc) notFound();
  const { data: contribs } = await admin
    .from('contributions')
    .select('id, contributor_character, agent_version, created_at')
    .eq('encounter_id', id)
    .order('created_at', { ascending: true })
    .limit(100);

  const e = enc as unknown as {
    started_at: string; ended_at: string | null; duration_sec: number | null; is_wipe: boolean | null; total_damage: number | null;
    eqemu_npc_types: { name: string | null } | null;
    encounter_players: { character_name: string; total_damage: number | null; dps: number | null }[];
  };
  const players = [...(e.encounter_players ?? [])].sort((a, b) => (b.total_damage ?? 0) - (a.total_damage ?? 0));
  const total = players.reduce((s, p) => s + (p.total_damage ?? 0), 0);
  const feedbackHref = onHost ? `${EQMIMIC_ORIGIN}/feedback` : '/feedback';

  return (
    <HostFrame onHost={onHost}>
    <div className="mx-auto max-w-3xl px-1 py-2 pb-12">
      <NewPageTag note="New page: one of your guild's fights." href={feedbackHref} />
      <h1 className="text-2xl text-gold">{cleanBossName(e.eqemu_npc_types?.name)}</h1>
      <p className="mt-1 text-sm text-dim tabular-nums">
        {guild.display_name} &middot; {when(e.started_at)} &middot; {fmtDuration(e.duration_sec)} &middot; {e.ended_at ? (e.is_wipe ? 'Wipe' : 'Killed') : 'Not killed'}
      </p>
      {guild.plan === 'commons' && <p className="mt-2 text-xs text-dim">{FREE_PLAN_LINE}</p>}

      <section aria-label="Players" className={`${CARD} mt-4`}>
        <h2 className="text-base text-text">Players</h2>
        {players.length === 0 ? <p className="mt-2 text-sm text-dim">No player rows yet.</p> : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-left text-xs text-dim">
                <tr className="border-b border-border">
                  <th className="py-1 pr-3">#</th>
                  <th className="py-1 pr-3">Player</th>
                  <th className="py-1 pr-3 text-right">Damage</th>
                  <th className="py-1 pr-3 text-right">DPS</th>
                  <th className="py-1 text-right">Share</th>
                </tr>
              </thead>
              <tbody>
                {players.map((p, i) => (
                  <tr key={p.character_name} className="border-b border-border/30">
                    <td className="py-1 pr-3 text-dim">{i + 1}</td>
                    <td className="py-1 pr-3 text-text">{p.character_name}</td>
                    <td className="py-1 pr-3 text-right">{fmtDmg(p.total_damage)}</td>
                    <td className="py-1 pr-3 text-right text-dim">{p.dps ? `${fmtDmg(p.dps)}/s` : '—'}</td>
                    <td className="py-1 text-right text-dim">{total > 0 ? `${(((p.total_damage ?? 0) / total) * 100).toFixed(1)}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="Uploaded by" className={`${CARD} mt-4`}>
        <h2 className="text-base text-text">Uploaded by</h2>
        {(contribs ?? []).length === 0 ? <p className="mt-2 text-sm text-dim">No uploads recorded.</p> : (
          <ul className="m-0 mt-2 list-none space-y-1 p-0 text-sm tabular-nums">
            {(contribs ?? []).map(c => (
              <li key={c.id} className="flex flex-wrap gap-x-4">
                <span className="text-text">{c.contributor_character ?? 'Unknown'}</span>
                <span className="text-dim">agent {c.agent_version ?? '—'}</span>
                <span className="text-dim">{c.created_at ? when(c.created_at) : '—'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="mt-4"><a href={`/guilds/${slug}/fights`} className="inline-flex min-h-11 items-center text-sm">&larr; Fights</a></p>
    </div>
    </HostFrame>
  );
}
