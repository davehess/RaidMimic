// OAuth callback — Supabase Auth sends Discord users here with a ?code=...
// query param after consent. Flow:
//   1. Exchange the code for a Supabase session (sets HTTP-only cookie)
//   2. Use the Discord provider_token from the session to hit
//      GET /users/@me/guilds/{guild_id}/member — confirms guild membership
//      and gives us the server nickname + roles
//   3. If not in our guild → sign out, redirect to /auth/signin with error
//   4. Else → upsert into wolfpack_members (server-side, service role key)
//      and redirect to the originally-requested page
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabaseServer } from '@/lib/supabase-server';
import { fetchGuildMember, memberAvatarUrl, memberDisplayName } from '@/lib/discord';
import { requestOrigin } from '@/lib/request-origin';
import { isLockedOut, verifiedDiscord } from '@/lib/lockout';
import { landingAfterSignIn } from '@/lib/landing';
import { isRaidmimicOrigin } from '@/lib/raidmimicHost';
import { openSignInCallback } from '@/lib/openSignIn';
import { VISITOR_GUILD, isVisitorRoles, mimicCodeFromNext, joinFromNext, markJoinRequest, visitorDecision, stampGuestCode, askForPass } from '../../../lib/visitorPass';   // relative on purpose, like termsAcceptance below
import { cleanGuestLabel } from '../../../lib/guestLink';
import { recordTermsAcceptance } from '../../../lib/termsAcceptance';   // relative on purpose: the tests that run this route mock every "@/" import by name

// Sanitize the post-login redirect target. Must be a same-origin relative
// path: starts with a single "/" (not "//", which is protocol-relative and an
// open-redirect vector) and contains no scheme. Anything else — an absolute
// URL, a localhost dashboard path that leaked in from the Mimic in-window
// browser, a malformed value — falls back to home so we never bounce the user
// to a 404 (or off-site) after a successful sign-in.
function safeNext(raw: string | null): string {
  if (!raw) return '/';
  let v = raw.trim();
  try { v = decodeURIComponent(v); } catch { /* keep as-is */ }
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\')) return '/';
  if (/[\r\n]/.test(v) || /^\/?[a-z][a-z0-9+.-]*:/i.test(v)) return '/';
  return v;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  // NOT url.origin — see lib/request-origin.ts
  const origin = requestOrigin(req);
  const code = url.searchParams.get('code');
  const next = safeNext(url.searchParams.get('next'));

  // raidmimic.com (DECISIONS §492): anyone with a Discord account signs in; no guild or role gate. Everything below
  // this line is Wolf Pack's gated path and is not reached from a raidmimic host.
  if (isRaidmimicOrigin(origin)) return openSignInCallback(req, origin, next);

  if (!code) {
    return NextResponse.redirect(`${origin}/auth/signin?error=missing_code`);
  }

  const supabase = supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.session) {
    return NextResponse.redirect(
      `${origin}/auth/signin?error=${encodeURIComponent(error?.message || 'session_failed')}`,
    );
  }

  const providerToken = data.session.provider_token;
  if (!providerToken) {
    await supabase.auth.signOut();
    return NextResponse.redirect(
      `${origin}/auth/signin?error=no_provider_token`,
    );
  }

  let member;
  try {
    member = await fetchGuildMember(providerToken);
  } catch (e: any) {
    await supabase.auth.signOut();
    return NextResponse.redirect(
      `${origin}/auth/signin?error=${encodeURIComponent('discord_api: ' + e.message)}`,
    );
  }

  if (!member) {
    await supabase.auth.signOut();
    return NextResponse.redirect(
      `${origin}/auth/signin?error=${encodeURIComponent('Not a Wolf Pack EQ member — sign in with the Discord account you use in our server.')}`,
    );
  }

  // Upsert membership row. Uses the service role key so this row gets
  // written regardless of the user's own RLS scope. We treat both a
  // missing key and a failed upsert as hard sign-in errors — silently
  // skipping means AuthBadge falls back to the global Discord info,
  // which looks like the gating "didn't take".
  const SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SR) {
    await supabase.auth.signOut();
    return NextResponse.redirect(
      `${origin}/auth/signin?error=${encodeURIComponent('SUPABASE_SERVICE_ROLE_KEY not set on the server — ask an admin to configure Vercel env vars.')}`,
    );
  }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    SR,
    { auth: { persistSession: false } },
  );

  // Resolve the user's role IDs to role names via wolfpack_roles (synced
  // by the bot every 6h). Then gate against ALLOWED_ROLE_NAMES — same
  // env var the Discord bot uses for officer/raid commands.
  const allowedNames = (process.env.ALLOWED_ROLE_NAMES || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  let userRoleNames: string[] = [];
  if (member.roles.length > 0) {
    const { data: roleRows } = await admin
      .from('wolfpack_roles')
      .select('role_id, name')
      .in('role_id', member.roles);
    userRoleNames = (roleRows || []).map((r: any) => r.name);
  }

  if (allowedNames.length > 0) {
    const hasAllowedRole = userRoleNames.some(n => allowedNames.includes(n));
    if (!hasAllowedRole) {
      // Visitor pass: a visitor who came from Mimic's Sign in button asks an officer for a pass instead of being
      // refused. They NEVER keep a website session and never get a wolfpack_members row: every path signs out first.
      const visitorCode = isVisitorRoles(member.roles) ? mimicCodeFromNext(next) : null;
      const wantsJoin = joinFromNext(next);
      if (visitorCode) {
        let visit: 'asked' | 'in' | 'denied' | 'retry' | null = null;
        let joinMarked = false;
        try {
          const discordId = String(member.user.id);   // from Discord's own answer to the provider token, never user_metadata
          const { data: pass } = await admin
            .from('visitor_passes')
            .select('status, expires_at, raid_view, decided_by_discord_id, display_name')
            .eq('guild_id', VISITOR_GUILD)
            .eq('discord_id', discordId)
            .maybeSingle();
          const decision = visitorDecision(pass, Date.now());
          const name = memberDisplayName(member);
          if (decision === 'denied') {
            visit = 'denied';
          } else if (decision === 'in' && pass?.decided_by_discord_id && pass.expires_at) {
            const stamped = await stampGuestCode(admin, {
              code: visitorCode, officerDiscordId: String(pass.decided_by_discord_id),
              label: cleanGuestLabel(pass.display_name || name) || 'Visitor',
              expiresAt: pass.expires_at, raidView: !!pass.raid_view, visitorDiscordId: discordId,
            });
            if (stamped) {
              await admin.from('visitor_passes').update({ last_user_code: visitorCode })
                .eq('guild_id', VISITOR_GUILD).eq('discord_id', discordId);
              visit = 'in';
            } else {
              // The officer already said yes; this code was used or timed out. Keep the yes and ask for a fresh code.
              visit = 'retry';
            }
          }
          // Not decided yet: ask (refusal stays the default when the ask cannot be saved).
          if (!visit && await askForPass(admin, { discordId, displayName: name, code: visitorCode, wantsJoin })) {
            visit = 'asked';
            joinMarked = wantsJoin;
          }
          // An already-decided pass: mark the join on its own. Its own try: a failed mark must never undo the decision.
          else if (visit && wantsJoin) { try { joinMarked = await markJoinRequest(admin, discordId); } catch { joinMarked = false; } }
        } catch { visit = null; }
        if (visit) {
          await supabase.auth.signOut();
          return NextResponse.redirect(`${origin}/auth/mimic-link?visit=${visit}${joinMarked ? '&join=1' : ''}`);
        }
      }
      await supabase.auth.signOut();
      const have = userRoleNames.length ? userRoleNames.join(', ') : '(none)';
      const startFromMimic = isVisitorRoles(member.roles) && !visitorCode ? ' Visiting? Start from the Sign in button in Raid Mimic.' : '';
      return NextResponse.redirect(
        `${origin}/auth/signin?error=${encodeURIComponent(
          `You need one of these roles to sign in: ${allowedNames.join(', ')}. You have: ${have}.${startFromMimic}`,
        )}`,
      );
    }
  }

  // Member lockout (the guild lead, 2026-10-13): an officer can pause a member whatever roles they hold, so a
  // locked-out member never gets a session here. Checked on the Discord id (the lock is keyed on it) and on the
  // auth user id; the upsert below would otherwise also refresh the row as if nothing had happened.
  if (await isLockedOut(verifiedDiscord(data.session.user.id, member.user.id))) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/auth/paused`);
  }

  const { error: upsertError } = await admin.from('wolfpack_members').upsert({
    discord_id:   member.user.id,
    user_id:      data.session.user.id,
    nickname:     memberDisplayName(member),
    global_name:  member.user.global_name,
    avatar_url:   memberAvatarUrl(member),
    roles:        member.roles,
    role_names:   userRoleNames,
    is_member:    true,
    joined_at:    member.joined_at,
    refreshed_at: new Date().toISOString(),
  }, { onConflict: 'discord_id' });

  if (upsertError) {
    await supabase.auth.signOut();
    return NextResponse.redirect(
      `${origin}/auth/signin?error=${encodeURIComponent('member_upsert: ' + upsertError.message)}`,
    );
  }

  // Which terms version this person signed in under (2026-11-01). Fail-open: the helper swallows its own errors.
  await recordTermsAcceptance(admin, data.session.user.id, member.user.id, origin);

  // From the main page (or no page) the beta build lands on the /me hub; see lib/landing.ts.
  return NextResponse.redirect(`${origin}${landingAfterSignIn(next, process.env.NEXT_PUBLIC_IS_BETA === '1')}`);
}
