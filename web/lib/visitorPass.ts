// Visitor passes: a Discord member who holds the Visitor role asks for a pass from Mimic's Sign in button, and an
// officer Allows or Denies it (Mimic's Command Center, or /admin/links). Table: visitor_passes (service role only).
// A visitor never gets a website session; the pass only ever stamps a Mimic link code as a guest (upload, and the
// raid view when the officer picks it). The pure parts (code parsing, the decision, the stamping shape) are kept apart
// from the database calls so a test can run them directly.
//
// Imports nothing from "@/" on purpose: test/visitor-pass-web.test.js loads this file as-is.
import type { SupabaseClient } from '@supabase/supabase-js';
import { guestExpiry, cleanGuestLabel } from './guestLink';
import { GUILD_TAG } from './guild';

export const VISITOR_GUILD = GUILD_TAG;
const DEFAULT_VISITOR_ROLE_ID = '1168909305135763456';
export const ASKING_WINDOW_MIN = 60;

// The Discord role ids that count as a visitor (env VISITOR_ROLE_IDS, comma separated).
export function visitorRoleIds(): string[] {
  const raw = (process.env.VISITOR_ROLE_IDS || '').trim() || DEFAULT_VISITOR_ROLE_ID;
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

export function isVisitorRoles(memberRoles: unknown): boolean {
  if (!Array.isArray(memberRoles)) return false;
  const want = new Set(visitorRoleIds());
  return memberRoles.some(r => want.has(String(r)));
}

// The Mimic link code from the sign-in's `next`, only when `next` is exactly /auth/mimic-link?code=<CODE>.
// Same code shape the mimic-link page accepts. Anything else (absolute URL, extra params, other path) is null.
// The one allowed extra is a trailing `&join=1`: the visitor chose "Sign in and ask to join".
const NEXT_CODE_RX = /^\/auth\/mimic-link\?code=([A-Z0-9]{4,12})(&join=1)?$/;
export function mimicCodeFromNext(next: unknown): string | null {
  if (typeof next !== 'string') return null;
  const m = NEXT_CODE_RX.exec(next);
  return m ? m[1] : null;
}

export function joinFromNext(next: unknown): boolean {
  if (typeof next !== 'string') return false;
  const m = NEXT_CODE_RX.exec(next);
  return !!m && m[2] === '&join=1';
}

export type VisitorPass = {
  status?: string | null;
  expires_at?: string | null;
};

// What the sign-in does with this visitor's pass. Anything unclear is 'ask' (refusal is the default: nobody gets in
// without an officer's yes), and a decision that has lapsed asks again.
export function visitorDecision(pass: VisitorPass | null | undefined, nowMs: number): 'denied' | 'in' | 'ask' {
  if (!pass) return 'ask';
  const exp = pass.expires_at ? Date.parse(pass.expires_at) : NaN;
  if (!Number.isFinite(exp) || exp <= nowMs) return 'ask';
  if (pass.status === 'denied') return 'denied';
  if (pass.status === 'allowed') return 'in';
  return 'ask';
}

// The one stamping shape: exactly what authorizeMimicForGuest writes, plus the raid-view flag and the visitor id.
export function guestStampFields(a: {
  officerDiscordId: string; label: string; expiresAt: string; raidView: boolean; visitorDiscordId: string;
}, nowIso: string) {
  return {
    authorized_at:            nowIso,
    authorized_user_id:       null,
    authorized_discord_id:    null,
    authorized_via:           'guest',
    authorized_by_discord_id: a.officerDiscordId,
    guest_label:              a.label,
    guest_expires_at:         a.expiresAt,
    guest_raid_view:          a.raidView,
    visitor_discord_id:       a.visitorDiscordId,
  };
}

// Stamp a link code as a guest pass. True when this call stamped it (an unexpired, not yet authorized code).
export async function stampGuestCode(admin: SupabaseClient, a: {
  code: string; officerDiscordId: string; label: string; expiresAt: string; raidView: boolean; visitorDiscordId: string;
}): Promise<boolean> {
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from('mimic_link_codes')
    .update(guestStampFields(a, now))
    .eq('user_code', a.code)
    .is('authorized_at', null)
    .gt('expires_at', now)
    .select('user_code');
  return !error && !!data && data.length > 0;
}

// A visitor asks (or asks again): the pass goes back to 'asking' and carries the code they asked with.
// join_requested_at is written only when the visitor asks to join, in the same upsert, so the bot's officer line can never
// read the ask before the join mark lands; a plain ask leaves an earlier join request as it was.
export async function askForPass(admin: SupabaseClient, a: { discordId: string; displayName: string | null; code: string; wantsJoin?: boolean }) {
  const now = new Date().toISOString();
  const { error } = await admin.from('visitor_passes').upsert({
    guild_id:              VISITOR_GUILD,
    discord_id:            a.discordId,
    display_name:          cleanGuestLabel(a.displayName),
    status:                'asking',
    requested_at:          now,
    last_user_code:        a.code,
    decided_at:            null,
    decided_by_discord_id: null,
    expires_at:            null,
    ...(a.wantsJoin ? { join_requested_at: now } : {}),
  }, { onConflict: 'guild_id,discord_id' });
  return !error;
}

// The visitor also asks to join the guild. Only the one column is written; the row must already exist (askForPass or a
// decided pass made it), so a visitor with no row is not given one here.
export async function markJoinRequest(admin: SupabaseClient, discordId: string): Promise<boolean> {
  const { data, error } = await admin
    .from('visitor_passes')
    .update({ join_requested_at: new Date().toISOString() })
    .eq('guild_id', VISITOR_GUILD)
    .eq('discord_id', discordId)
    .select('discord_id');
  return !error && !!data && data.length > 0;
}

type Officer = { discordId: string; name: string };
export type DecideResult = 'ok' | 'not_found' | 'error';

async function readPass(admin: SupabaseClient, discordId: string) {
  const { data } = await admin
    .from('visitor_passes')
    .select('discord_id, display_name, last_user_code')
    .eq('guild_id', VISITOR_GUILD)
    .eq('discord_id', discordId)
    .maybeSingle();
  return data as { discord_id: string; display_name: string | null; last_user_code: string | null } | null;
}

export async function allowVisitor(admin: SupabaseClient, a: { discordId: string; raidView: boolean; officer: Officer }): Promise<DecideResult> {
  const pass = await readPass(admin, a.discordId);
  if (!pass) return 'not_found';
  const expiresAt = guestExpiry('tonight');
  if (!expiresAt) return 'error';
  const { error } = await admin.from('visitor_passes').update({
    status: 'allowed', raid_view: a.raidView, decided_at: new Date().toISOString(),
    decided_by_discord_id: a.officer.discordId, expires_at: expiresAt,
  }).eq('guild_id', VISITOR_GUILD).eq('discord_id', a.discordId);
  if (error) return 'error';
  // The code they asked with, if it is still open, is stamped now so their Mimic links within seconds.
  let stamped = false;
  if (pass.last_user_code) {
    stamped = await stampGuestCode(admin, {
      code: pass.last_user_code, officerDiscordId: a.officer.discordId,
      label: cleanGuestLabel(pass.display_name) || 'Visitor', expiresAt, raidView: a.raidView, visitorDiscordId: a.discordId,
    });
  }
  await admin.from('audit_log').insert({
    action: 'visitor_allowed', actor_discord_id: a.officer.discordId, actor_name: a.officer.name,
    payload: { visitor_discord_id: a.discordId, raid_view: a.raidView, expires_at: expiresAt, stamped, via: 'admin_links' },
  });
  return 'ok';
}

export async function denyVisitor(admin: SupabaseClient, a: { discordId: string; officer: Officer }): Promise<DecideResult> {
  const pass = await readPass(admin, a.discordId);
  if (!pass) return 'not_found';
  const expiresAt = guestExpiry('tonight');
  if (!expiresAt) return 'error';
  const now = new Date().toISOString();
  const { error } = await admin.from('visitor_passes').update({
    status: 'denied', decided_at: now, decided_by_discord_id: a.officer.discordId, expires_at: expiresAt,
  }).eq('guild_id', VISITOR_GUILD).eq('discord_id', a.discordId);
  if (error) return 'error';
  // Any live guest session this visitor already holds ends now.
  await admin.from('mimic_sessions').update({ revoked_at: now })
    .eq('scope', 'guest').eq('visitor_discord_id', a.discordId).is('revoked_at', null);
  // A pass approved but not yet picked up by the visitor's Mimic is spent too (the bot refuses a guest code whose
  // guest_expires_at has passed).
  await admin.from('mimic_link_codes').update({ guest_expires_at: now })
    .eq('visitor_discord_id', a.discordId).eq('authorized_via', 'guest');
  await admin.from('audit_log').insert({
    action: 'visitor_denied', actor_discord_id: a.officer.discordId, actor_name: a.officer.name,
    payload: { visitor_discord_id: a.discordId, expires_at: expiresAt, via: 'admin_links' },
  });
  return 'ok';
}
