-- Visitors can ask to join the guild (the guild lead, 2026-12-14: "add the request to join your guild section"): a visitor
-- who signs in from Mimic may tick "ask to join" as well as ask for tonight's pass. The ask is one timestamp on their
-- existing visitor_passes row; an officer sees it on /admin/links and in the Discord line, and answers in Discord.
-- Additive and idempotent; nothing is dropped or rewritten. Same access as the table: service role only.
alter table public.visitor_passes add column if not exists join_requested_at timestamptz;

comment on column public.visitor_passes.join_requested_at is
  'When this visitor last asked to join the guild; null when they have not, or an officer marked it done. A pass ask without the join choice leaves it as it was.';
