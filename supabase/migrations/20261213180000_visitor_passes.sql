-- Visitor passes (the guild lead, 2026-12-13; DECISIONS §699): a Discord member holding the Visitor/Inactive role signs in
-- from Mimic to ASK for a pass; an officer allows or denies each one. One row per visitor per guild. Written by the
-- website's sign-in callback and by the bot (service role); no policy, so nobody else can read or write it.
create table if not exists public.visitor_passes (
  guild_id              text        not null default 'wolfpack',
  discord_id            text        not null,
  display_name          text,
  status                text        not null default 'asking',
  raid_view             boolean     not null default false,
  requested_at          timestamptz not null default now(),
  decided_at            timestamptz,
  decided_by_discord_id text,
  expires_at            timestamptz,
  last_user_code        text,
  primary key (guild_id, discord_id)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'visitor_passes_status_known') then
    alter table public.visitor_passes
      add constraint visitor_passes_status_known check (status in ('asking', 'allowed', 'denied'));
  end if;
end $$;

alter table public.visitor_passes enable row level security;

comment on table public.visitor_passes is
  'One row per visitor per guild: asking, allowed or denied, and whether the pass carries the raid view. Service role only.';

-- What the officer chose rides the link code, then the session the bot mints from it.
alter table public.mimic_link_codes add column if not exists guest_raid_view    boolean;
alter table public.mimic_link_codes add column if not exists visitor_discord_id text;
alter table public.mimic_sessions   add column if not exists raid_view          boolean;
alter table public.mimic_sessions   add column if not exists visitor_discord_id text;

create index if not exists mimic_sessions_visitor_idx
  on public.mimic_sessions (visitor_discord_id) where visitor_discord_id is not null;
