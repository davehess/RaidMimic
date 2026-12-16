-- Raid Mimic relay, auto mode: a raidmimic.com player claims a character by playing it (relay 1.4.0, DECISIONS §715-716).
--
-- relay_owns_character (20261115190000) answers "does this session's account hold this character?". For a player session
-- (scope 'player', the free raidmimic.com link) the answer was no for every character the person had not registered, so
-- auto mode refused them. This function lets the relay record the claim when the owns check fails, then proceed.
--
-- Rules, all inside the function so the relay (which holds only the anon key) cannot widen them:
--   * only a live session: the token exists, is not revoked, has not expired, carries a discord_id, and its scope is 'player';
--     a member session, a guest, an unknown token and a malformed name all answer false;
--   * the player is the hub_players row for that discord_id (not deleted). A player session always has one
--     (relay_resolve_session returns null for a 'player' session without it), so this never creates a player: no row, false;
--   * a player holds at most 10 characters with proof 'claimed' or 'proven'; an 11th claim answers false and writes nothing;
--   * claims are never exclusive: two players may hold the same name, and this never sets 'contested' (a name already
--     'contested' for this player stays so and answers false);
--   * the insert is ON CONFLICT DO NOTHING on (player_id, name_lc): claiming a name already held is a no-op that answers true.
-- Returns a bare boolean: true when the character is now held by this player. Non-destructive: it only inserts.
--
-- Same shape as relay_owns_character: SECURITY DEFINER, pinned search_path, EXECUTE for anon and service_role only.
-- Idempotent: safe to apply twice. Apply BEFORE the relay 1.4.0 deploys (until then the relay's claim call fails and an
-- auto hello for an unregistered player character answers 'unavailable' and retries).

create or replace function public.relay_claim_character(p_token text, p_name text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s record;
  v_player uuid;
begin
  if p_token is null or p_token !~ '^wpms_[0-9a-f]{64}$' then
    return false;
  end if;
  -- the relay's name rule, and hub_characters.name's own 3..24 check
  if p_name is null or p_name !~ '^[A-Za-z'']{3,24}$' then
    return false;
  end if;

  select scope, discord_id, expires_at, revoked_at
    into s
    from public.mimic_sessions
   where session_token = p_token
   limit 1;
  if not found or s.revoked_at is not null or s.discord_id is null then
    return false;
  end if;
  if s.scope is distinct from 'player' then
    return false;
  end if;
  if s.expires_at is not null and s.expires_at <= now() then
    return false;
  end if;

  select player_id into v_player
    from public.hub_players
   where discord_id = s.discord_id and deleted_at is null
   limit 1;
  if v_player is null then
    return false;
  end if;

  -- two claims for one player at once must not both slip under the cap
  perform pg_advisory_xact_lock(hashtext('relay_claim:' || v_player::text));

  if exists (
    select 1 from public.hub_characters
     where player_id = v_player and name_lc = lower(p_name) and proof in ('claimed', 'proven')
  ) then
    return true;
  end if;

  if (select count(*) from public.hub_characters
       where player_id = v_player and proof in ('claimed', 'proven')) >= 10 then
    return false;
  end if;

  insert into public.hub_characters (player_id, name, name_lc, proof, first_seen_at, last_seen_at)
  values (v_player, p_name, lower(p_name), 'claimed', now(), now())
  on conflict (player_id, name_lc) do nothing;

  return exists (
    select 1 from public.hub_characters
     where player_id = v_player and name_lc = lower(p_name) and proof in ('claimed', 'proven')
  );
end;
$$;

revoke all on function public.relay_claim_character(text, text) from public, anon, authenticated;
grant execute on function public.relay_claim_character(text, text) to anon, service_role;
