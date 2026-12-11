-- 20261211020000_raid_track_minutes_other.sql
-- Another group's raid, recorded from a member's Mimic, kept 7 days (DECISIONS §692, closes §408 as option A).
--
-- Why a sibling table and not a raid_kind column on raid_track_minutes: that table's primary key is
-- (guild_id, minute_at), so a minute in which our raid and another group's raid both stand could not hold two rows
-- without dropping and re-creating the key (a DDL drop on the table the replay, the spectator, the share links and
-- the raid review all read). A table of its own needs no change to the old one, and no reader of it can show
-- another group's raid by mistake. utils/raidTrack.js writes the row (same shape, format in 20261005020000) and the
-- midnight chain in index.js deletes rows past RAID_TRACK_OTHER_RETENTION_DAYS (default 7).
--
-- Not archived to Tower (scripts/lib/archive-merge.sql does not list it): it is short-lived by design.
-- Privacy: a character with characters.exclude_from_stats is never written, as for raid_track_minutes.
-- Access: service_role only (RLS on, no policy). Idempotent. Creates only; nothing is dropped or deleted.

create table if not exists public.raid_track_minutes_other (
  guild_id   text        not null,
  minute_at  timestamptz not null,   -- start of the UTC minute
  night_key  text,
  raiders    integer     not null default 0,
  frames     integer     not null default 0,
  zones      text[]      not null default '{}',
  data       text        not null,   -- compact JSON, same format as raid_track_minutes
  created_at timestamptz not null default now(),
  primary key (guild_id, minute_at)
);

-- The sweep filters on minute_at alone, so minute_at leads its own index (the threat-snapshot sweep lesson).
create index if not exists raid_track_minutes_other_minute_at_idx on public.raid_track_minutes_other (minute_at);

alter table public.raid_track_minutes_other enable row level security;
