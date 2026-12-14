'use server';
// Allow or deny a visitor's pass from /admin/links (the same effects as Mimic's Command Center buttons; the shared
// logic is web/lib/visitorPass.ts). Every action starts with requireOfficer(): a server action is a public POST endpoint.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase';
import { requireOfficer } from '@/lib/officer';
import { allowVisitor, denyVisitor, VISITOR_GUILD } from '@/lib/visitorPass';

const PAGE = '/admin/links';

async function actorOf(userId: string) {
  const { data } = await supabaseAdmin()
    .from('wolfpack_members')
    .select('discord_id, nickname, global_name')
    .eq('user_id', userId)
    .maybeSingle();
  return data
    ? { discordId: String(data.discord_id), name: data.nickname?.trim() || data.global_name?.trim() || String(data.discord_id) }
    : null;
}

function visitorIdOf(formData: FormData): string | null {
  const id = String(formData.get('discord_id') || '').trim();
  return /^\d{5,25}$/.test(id) ? id : null;
}

export async function allowVisitorAction(formData: FormData) {
  const userId = await requireOfficer();
  const officer = await actorOf(userId);
  if (!officer) redirect(`${PAGE}?verr=no_actor`);
  const discordId = visitorIdOf(formData);
  if (!discordId) redirect(`${PAGE}?verr=bad_id`);
  const raidView = String(formData.get('raid_view') || '') === '1';

  const res = await allowVisitor(supabaseAdmin(), { discordId: discordId!, raidView, officer: officer! });
  if (res === 'not_found') redirect(`${PAGE}?verr=not_found`);
  if (res !== 'ok') redirect(`${PAGE}?verr=update_failed`);
  revalidatePath(PAGE);
  redirect(`${PAGE}?vok=allowed`);
}

// An officer has answered a join request in Discord: take it off the list.
export async function doneJoinRequestAction(formData: FormData) {
  const userId = await requireOfficer();
  const officer = await actorOf(userId);
  if (!officer) redirect(`${PAGE}?verr=no_actor`);
  const discordId = visitorIdOf(formData);
  if (!discordId) redirect(`${PAGE}?verr=bad_id`);

  const admin = supabaseAdmin();
  const { error } = await admin.from('visitor_passes').update({ join_requested_at: null })
    .eq('guild_id', VISITOR_GUILD).eq('discord_id', discordId!);
  if (error) redirect(`${PAGE}?verr=update_failed`);
  await admin.from('audit_log').insert({
    action: 'visitor_join_done', actor_discord_id: officer!.discordId, actor_name: officer!.name,
    payload: { visitor_discord_id: discordId, via: 'admin_links' },
  });
  revalidatePath(PAGE);
  redirect(PAGE);
}

export async function denyVisitorAction(formData: FormData) {
  const userId = await requireOfficer();
  const officer = await actorOf(userId);
  if (!officer) redirect(`${PAGE}?verr=no_actor`);
  const discordId = visitorIdOf(formData);
  if (!discordId) redirect(`${PAGE}?verr=bad_id`);

  const res = await denyVisitor(supabaseAdmin(), { discordId: discordId!, officer: officer! });
  if (res === 'not_found') redirect(`${PAGE}?verr=not_found`);
  if (res !== 'ok') redirect(`${PAGE}?verr=update_failed`);
  revalidatePath(PAGE);
  redirect(`${PAGE}?vok=denied`);
}
