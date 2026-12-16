-- Claim proof: a raidmimic.com player proves a character is theirs by saying a short code once in chat; another Mimic user
-- whose OWN character is strongly owned sees the server-stamped log line and their agent vouches to the bot, which marks
-- the claimant's hub_characters row proof = 'proven' (DECISIONS §721; this is the server half only: the agent detector,
-- the relay and the overlay are later work).
--
-- Three things:
--   1. hub_proof_codes: the code a claimant asks for. 'RM-' + 4 characters from the relay's CODE_ALPHABET (no 0 O 1 I L).
--      One ACTIVE code per (player, name): the partial unique index below covers every row with used_at null, and the bot
--      retires a player's older unused code for that name (used_at set) before it issues a new one. 15-minute expiry.
--      The table is never swept here: a sweep is a later, separate migration (it needs an index on issued_at first, the
--      2026-09-01 lesson, which this file already adds).
--   2. hub_character_vouches: the audit ledger, one row per accepted vouch. A revoked_at column lets an officer withdraw one.
--   3. relay_character_proof(token, character): how strongly the token's account holds a name. ADDITIVE: it sits beside
--      relay_owns_character (20261115190000) and changes nothing about it.
--
-- hub_proof_codes and hub_character_vouches carry NO guild_id (person tables, like hub_characters). RLS is ON with NO
-- policies and anon/authenticated hold no grants: the bot writes both with the service role.
--
-- No FK uses a cascade: a player's account is anonymised, never removed (20261116000100_self_delete_trial_and_archive.sql),
-- so these rows never need one, and a ledger should outlive what it describes.
--
-- Idempotent: applying it twice is harmless. Apply BEFORE the bot version that writes them deploys.

-- 1. codes
create table if not exists public.hub_proof_codes (
  id          bigint      generated always as identity primary key,
  code        text        not null check (code ~ '^RM-[2-9A-HJKMNP-Z]{4}$'),
  player_id   uuid        not null references public.hub_players (player_id),
  name_lc     text        not null check (char_length(name_lc) between 3 and 24),
  issued_at   timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  check (expires_at > issued_at and expires_at <= issued_at + interval '1 hour')
);

-- one active (unused) code per player and name
create unique index if not exists hub_proof_codes_one_active
  on public.hub_proof_codes (player_id, name_lc) where used_at is null;
-- a vouch looks a code up by (code, speaker's name); two players never hold the same unused code for the same name
create unique index if not exists hub_proof_codes_code_active
  on public.hub_proof_codes (code, name_lc) where used_at is null;
-- the hourly issue limit counts a player's recent rows
create index if not exists hub_proof_codes_player_issued_idx
  on public.hub_proof_codes (player_id, issued_at);

-- 2. the audit ledger
create table if not exists public.hub_character_vouches (
  id                  bigint      generated always as identity primary key,
  claimant_player_id  uuid        not null references public.hub_players (player_id),
  name_lc             text        not null check (char_length(name_lc) between 3 and 24),
  code                text        not null,
  voucher_discord_id  text        not null,
  voucher_player_id   uuid        references public.hub_players (player_id),   -- null when the voucher has no hub account (a Wolf Pack member)
  voucher_character   text        not null,
  channel             text        not null check (channel in ('raid', 'group', 'say')),
  said_at             timestamptz not null,
  received_at         timestamptz not null default now(),
  revoked_at          timestamptz
);

-- the per-voucher hourly and daily caps count by voucher and time
create index if not exists hub_character_vouches_voucher_idx
  on public.hub_character_vouches (voucher_discord_id, received_at);
create index if not exists hub_character_vouches_claimant_idx
  on public.hub_character_vouches (claimant_player_id, name_lc);

alter table public.hub_proof_codes       enable row level security;
alter table public.hub_character_vouches enable row level security;

revoke all on public.hub_proof_codes       from anon, authenticated;
revoke all on public.hub_character_vouches from anon, authenticated;

comment on table public.hub_proof_codes is
  'Short-lived codes a raidmimic.com player says in chat to prove a character (utils/hubProof.js, web/app/characters/actions.ts). Service role only: RLS on, no policies.';
comment on table public.hub_character_vouches is
  'Audit ledger of accepted character vouches (utils/hubProof.js). Service role only: RLS on, no policies.';

-- 3. how strongly does this token's account hold this name?
--   'guild'    the Wolf Pack characters table links it to the session's Discord id (own row, or an alt of the session's main)
--   'proven'   a hub_characters row of the session's player says proven
--   'claimed'  a hub_characters row of the session's player says claimed (an upload, nothing more)
--   'none'     anything else: no row, a contested row, a bad token, a revoked or expired session
-- Same session checks and the same Wolf Pack join as relay_owns_character. It returns a bare word: no id, no name, no list.
create or replace function public.relay_character_proof(p_token text, p_character text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  s     record;
  v_proof text;
begin
  if p_token is null or p_token !~ '^wpms_[0-9a-f]{64}$' then
    return 'none';
  end if;
  if p_character is null or p_character !~ '^[A-Za-z'']{1,24}$' then
    return 'none';
  end if;

  select scope, discord_id, expires_at, revoked_at
    into s
    from public.mimic_sessions
   where session_token = p_token
   limit 1;
  if not found or s.revoked_at is not null or s.discord_id is null then
    return 'none';
  end if;
  if s.scope = 'guest' and (s.expires_at is null or s.expires_at <= now()) then
    return 'none';
  end if;

  if exists (
    select 1
      from public.characters c
     where lower(c.name) = lower(p_character)
       and (
         c.discord_id = s.discord_id
         or exists (
           select 1
             from public.characters m
            where m.guild_id = c.guild_id
              and lower(m.name) = lower(c.main_name)
              and m.discord_id = s.discord_id
         )
       )
  ) then
    return 'guild';
  end if;

  select hc.proof
    into v_proof
    from public.hub_characters hc
    join public.hub_players hp on hp.player_id = hc.player_id
   where hp.discord_id = s.discord_id
     and hp.deleted_at is null
     and hc.name_lc = lower(p_character)
   limit 1;

  if v_proof = 'proven' then
    return 'proven';
  elsif v_proof = 'claimed' then
    return 'claimed';
  end if;
  return 'none';
end;
$$;

revoke all on function public.relay_character_proof(text, text) from public, anon, authenticated;
grant execute on function public.relay_character_proof(text, text) to anon, service_role;
