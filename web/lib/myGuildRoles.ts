// The guilds the signed-in player leads or officers, for the raidmimic.com menus (the guild lead, 2026-12-17: "the menus
// should be dynamic - i'm already a raid leader"). Server only. The user comes from the session, never from a request;
// signed out or any failure is [] and the menu stays the static one. cache() = one read per request, shared by the shell
// and any page that asks (the /register card).
import { cache } from 'react';
import { supabaseServer } from '@/lib/supabase-server';
import { discordIdOf } from '@/lib/lockout';
import { loadHubGuilds } from '@/lib/hubGuildsLoad';
import { canManageInvites } from '@/lib/hubGuilds';
import { isOfficer } from '@/lib/officer';
import { GUILD_NAME, GUILD_TAG } from '@/lib/guild';
import type { LedGuild } from '@/lib/raidmimicNav';

export const myGuildRoles = cache(async (): Promise<LedGuild[]> => {
  try {
    const { data: { user } } = await supabaseServer().auth.getUser();
    if (!user) return [];
    const discordId = discordIdOf(user);
    const [hub, site] = await Promise.all([discordId ? loadHubGuilds(discordId) : Promise.resolve([]), isOfficer(user.id)]);
    const out: LedGuild[] = hub.filter(g => canManageInvites(g.role)).map(g => ({ guild_id: g.guild_id, name: g.name, role: g.role }));
    // The built-in guild's site officers run it from /guilds/<slug> without a registry role (app/guilds/[slug]/page.tsx).
    if (site && !out.some(g => g.guild_id === GUILD_TAG)) out.push({ guild_id: GUILD_TAG, name: GUILD_NAME, role: 'officer' });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
});
