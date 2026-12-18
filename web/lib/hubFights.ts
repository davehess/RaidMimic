// Who may read a hub guild's fights (/guilds/<slug>/fights and /fights/<id>): the same membership check as
// web/app/guilds/[slug]/page.tsx (hub_guilds + hub_players + hub_memberships through guildAccess), kept in one place
// so both fight pages gate identically. Only an active member passes; everyone else gets null and the page answers
// with notFound(), the same answer the guild page gives a closed guild.
import { supabaseAdmin } from '@/lib/supabase';
import { guildAccess } from '@/lib/hubGuilds';

export type FightsGuild = { guild_id: string; display_name: string; plan: string };

// DECISIONS §733: a Commons (free) guild's fights are kept 9 days (tuning key hub_free_keep_days, default 9).
// The web has no tuning reader, so the default is spelled out here; change both together.
export const HUB_FREE_KEEP_DAYS = 9;
export const FREE_PLAN_LINE = `Free plan: fights are kept ${HUB_FREE_KEEP_DAYS} days.`;

export async function memberGuild(slug: string, discordId: string | null): Promise<FightsGuild | null> {
  if (!discordId) return null;
  try {
    const admin = supabaseAdmin();
    const { data: g } = await admin.from('hub_guilds').select('guild_id, display_name, plan, open_join, suspended_at').eq('guild_id', slug).maybeSingle();
    if (!g) return null;
    const { data: player } = await admin.from('hub_players').select('player_id').eq('discord_id', discordId).is('deleted_at', null).maybeSingle();
    if (!player) return null;
    const { data: m } = await admin.from('hub_memberships').select('role, left_at').eq('guild_id', slug).eq('player_id', player.player_id).maybeSingle();
    return guildAccess(g, m ?? null).kind === 'member' ? { guild_id: g.guild_id, display_name: g.display_name, plan: g.plan } : null;
  } catch {
    return null;   // the registry is not applied here: there is no such guild to show
  }
}
