-- 20261217070000_encounter_spawn_id.sql
--
-- The twelve Rathe Councilmen share one name across two npc types (222003 mezzable, 222039 not; six spawn points each,
-- poearthb/encounters/RatheCouncil.lua), and uploads resolve by name to 222003. find_or_create_encounter merges every upload for an
-- npc inside the +/-30 minute window, so a night of councilmen collapsed into a few encounters and, because contributions
-- upserts on (encounter_id, source, contributor_character), a raider's second councilman overwrote their first.
--
-- The agent now sends the SPAWN ID of the mob the uploader fought (encounter.target_spawn_id, proven by their Zeal target).
-- This migration lets the dedup tell two spawns of one npc apart:
--   * encounters.spawn_id (nullable int; null = unknown, which is every existing row and every older agent);
--   * find_or_create_encounter(..., p_spawn_id int default null): a candidate encounter matches only when
--     p_spawn_id is null OR the row's spawn_id is null OR they are equal; a row with the SAME spawn is preferred over a
--     nearer unknown one. An unknown (null) row is joined but never stamped; a new row is inserted with p_spawn_id.
--     A null p_spawn_id behaves exactly as before.
--   * The bot sends p_spawn_id only for bosses an officer lists in tuning spawn_split_bosses (empty by default), so
--     applying this changes nothing until one is listed. The function also ignores an id outside 1..65535 (Zeal ids are
--     16-bit), so a direct caller cannot make one either.
--
-- Everything else in the function is the live definition (20261031200000_guild_rls_slice2.sql, compared with
-- pg_get_functiondef on 2026-12-17): the guild guard, SECURITY DEFINER, search_path pinned to public, the advisory lock,
-- the sequential-kill splitter and the gap split.
--
-- THE OLD SIGNATURE IS DROPPED. Adding an argument with `create or replace` would leave BOTH
-- (text,int,timestamptz,int,int,text) and the new 7-argument function; a call that omits p_spawn_id then matches both
-- (the new one through its default) and PostgREST answers "could not choose the best candidate function". So the old one is
-- dropped in the same migration. This is the only DROP; because the Supabase MCP may stall on destructive-looking
-- statements, paste this file into the SQL Editor if apply_migration hangs.
--
-- GRANTS ARE RESTATED. A new function gets the default ACL, so the migration revokes it from public, anon and authenticated
-- and grants EXECUTE to service_role and guild_scoped, which is exactly the live ACL of the old one
-- ({postgres, service_role, guild_scoped}, read 2026-12-17).
--
-- ORDER (advice, not a requirement): apply this migration before listing a boss in spawn_split_bosses. The bot sends
-- p_spawn_id only for a listed boss, and retries without it on a 404, so either deploy order keeps every upload.
-- Clearing the list stops new splits; encounters already split stay split (nothing re-merges them).
-- The bot survives either order anyway: findOrCreateEncounter retries without p_spawn_id when PostgREST answers 404.
-- ROLLBACK (bot first is not required, see above):
--   drop function if exists public.find_or_create_encounter(text, integer, timestamptz, integer, integer, text, integer);
--   then the CREATE OR REPLACE block of section 3 of 20261031200000_guild_rls_slice2.sql, then BOTH of:
--   revoke all on function public.find_or_create_encounter(text, integer, timestamptz, integer, integer, text) from public, anon, authenticated;
--   grant execute on function public.find_or_create_encounter(text, integer, timestamptz, integer, integer, text) to service_role, guild_scoped;
-- (Without the revoke a recreated function is executable by PUBLIC, and with no guild claim its guard is skipped.)
-- Keep the spawn_id column: it is inert under the old function and is the only lasting record of which spawn was fought.

alter table public.encounters add column if not exists spawn_id integer;

drop function if exists public.find_or_create_encounter(text, integer, timestamp with time zone, integer, integer, text);

CREATE OR REPLACE FUNCTION public.find_or_create_encounter(p_guild_id text, p_npc_id integer, p_started_at timestamp with time zone, p_duration integer, p_window_min integer DEFAULT 30, p_zone_short text DEFAULT NULL::text, p_spawn_id integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id        uuid;
  v_start     timestamptz;
  v_dur       integer;
  v_dmg       bigint;
  v_ended     timestamptz;
  v_spawn     integer;
  v_hp        bigint;
  v_zone      text;
  v_match_end timestamptz;
  v_gap       interval := interval '15 minutes';
begin
  -- A guild-scoped caller (its JWT carries a guild_id claim) may only write its own guild. The claim is the caller's, read
  -- from the request settings; the service role sends none and skips the check.
  if public.app_guild_id() is not null and p_guild_id is distinct from public.app_guild_id() then
    raise exception 'guild mismatch';
  end if;

  -- Zeal spawn ids are 16-bit and 0 means "no target": anything else is not a spawn, so it is treated as unknown.
  if p_spawn_id is not null and (p_spawn_id < 1 or p_spawn_id > 65535) then
    p_spawn_id := null;
  end if;

  -- Serialize concurrent uploads of the SAME boss so the dedup SELECT below
  -- cannot race a sibling INSERT. Auto-released at COMMIT.
  perform pg_advisory_xact_lock(hashtextextended(p_guild_id || ':' || p_npc_id::text, 0));

  select hp into v_hp from eqemu_npc_types where id = p_npc_id;

  select id, started_at, coalesce(duration_sec, 0), coalesce(total_damage, 0), ended_at, spawn_id
    into v_id, v_start, v_dur, v_dmg, v_ended, v_spawn
  from encounters
  where guild_id = p_guild_id
    and npc_id   = p_npc_id
    and started_at between p_started_at - (p_window_min || ' minutes')::interval
                       and p_started_at + (p_window_min || ' minutes')::interval
    -- Two spawns of one npc are two encounters. Unknown on either side (null) still matches, as before.
    and (p_spawn_id is null or spawn_id is null or spawn_id = p_spawn_id)
    -- An upload that knows its spawn ranks only rows the two splitters below would ACCEPT (the Tribunal, Lashing re-trial,
    -- 2026-12-17): otherwise a same-spawn row that fails them (a wipe 20 minutes earlier) hides the nearer row the re-pull
    -- really belongs to. The same tests as below, per row; a null p_spawn_id skips this, so the old path is unchanged.
    and (p_spawn_id is null or (
      not (v_hp is not null and v_hp > 0
           and coalesce(total_damage, 0) >= 0.9 * v_hp
           and ended_at is not null
           and p_started_at > started_at + make_interval(secs => greatest(coalesce(duration_sec, 0), 60) + 120))
      and not (p_started_at > greatest(started_at + make_interval(secs => greatest(coalesce(duration_sec, 0), 60)),
                                       coalesce(ended_at, started_at)) + v_gap
               or p_started_at + make_interval(secs => greatest(coalesce(p_duration, 0), 60)) + v_gap < started_at)
    ))
  -- The same spawn wins over an unknown one, whatever the time distance (the Tribunal, Lashing, 2026-12-17: nearest-first
  -- let an upload for spawn 111 land on a nearer unknown row that was really another councilman).
  -- `is not distinct from`, never `=`: a null spawn_id makes `=` NULL, and DESC sorts NULLs FIRST, so the unknown row
  -- would win again (caught by running the function in PGlite, 2026-12-17).
  order by (p_spawn_id is not null and spawn_id is not distinct from p_spawn_id) desc,
           abs(extract(epoch from (started_at - p_started_at)))
  limit 1;

  if v_id is not null then
    select hp into v_hp from eqemu_npc_types where id = p_npc_id;
    if v_hp is not null and v_hp > 0
       and v_dmg >= 0.9 * v_hp
       and v_ended is not null   -- only a CONFIRMED kill can have respawned
       and p_started_at > v_start + make_interval(secs => greatest(v_dur, 60) + 120)
    then
      v_id := null;
    end if;
  end if;

  -- A separate attempt: it began long after the matched fight ended (or ended long before it began).
  if v_id is not null then
    v_match_end := greatest(v_start + make_interval(secs => greatest(v_dur, 60)), coalesce(v_ended, v_start));
    if p_started_at > v_match_end + v_gap
       or p_started_at + make_interval(secs => greatest(coalesce(p_duration, 0), 60)) + v_gap < v_start
    then
      v_id := null;
    end if;
  end if;

  -- An encounter whose spawn is unknown is never stamped by a later upload (the Tribunal, Flame + Lashing, 2026-12-17):
  -- it may have been opened by an older agent for ANOTHER councilman, and a stamp would make that guess permanent. Such a
  -- row is joined as before (no worse than the old merge); only rows created by an upload that knew its spawn carry one.

  if v_id is null then
    v_zone := coalesce(
      p_zone_short,
      (select zone_short from bosses_local where npc_id = p_npc_id limit 1)
    );

    insert into encounters (guild_id, npc_id, started_at, duration_sec, zone_short, spawn_id)
    values (p_guild_id, p_npc_id, p_started_at, p_duration, v_zone, p_spawn_id)
    returning id into v_id;
  end if;

  return v_id;
end;
$function$;

revoke all on function public.find_or_create_encounter(text, integer, timestamp with time zone, integer, integer, text, integer) from public, anon, authenticated;
grant execute on function public.find_or_create_encounter(text, integer, timestamp with time zone, integer, integer, text, integer) to service_role, guild_scoped;
