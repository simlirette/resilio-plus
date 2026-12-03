-- Watch link (Garmin HYROX TRAININGS). The watch calls the `watch-plan` / `watch-log` Edge Functions with
-- a code made in the app. Only the SHA-256 of the code is stored. Both functions skip the JWT check and
-- validate the code themselves (service role inside the function, never on the watch).

create table public.watch_tokens (
  id           uuid primary key default gen_random_uuid(),
  athlete_id   uuid not null references public.athletes (id) on delete cascade,
  label        text not null default 'Watch',
  token_hash   text not null unique,                 -- sha-256 hex of the code
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index watch_tokens_athlete on public.watch_tokens (athlete_id);

-- The athlete sees label and dates only (column grants: token_hash is never readable); creates a code
-- (hash computed in the app) and revokes it. Nothing else changes.
revoke all on public.watch_tokens from anon, authenticated;
grant select (id, athlete_id, label, created_at, last_used_at, revoked_at) on public.watch_tokens to authenticated;
grant insert (athlete_id, label, token_hash) on public.watch_tokens to authenticated;
grant update (revoked_at) on public.watch_tokens to authenticated;
grant all on public.watch_tokens to service_role;

alter table public.watch_tokens enable row level security;
create policy watch_tokens_select_own on public.watch_tokens for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy watch_tokens_insert_own on public.watch_tokens for insert to authenticated
  with check (athlete_id in (select public.my_athlete_ids()));
create policy watch_tokens_update_own on public.watch_tokens for update to authenticated
  using (athlete_id in (select public.my_athlete_ids()))
  with check (athlete_id in (select public.my_athlete_ids()));

-- Logs written by the watch.
alter table public.session_logs drop constraint session_logs_source_check;
alter table public.session_logs add constraint session_logs_source_check
  check (source in ('app', 'hevy', 'strava', 'watch'));
-- Idempotency key made on the watch: a resend never writes a second row (NULL rids stay free).
alter table public.session_logs add column rid text;
create unique index session_logs_rid on public.session_logs (athlete_id, rid);

-- "Today + next 2 days" for the watch are counted in this zone (the phone's zone is not known to a function).
alter table public.athletes add column timezone text not null default 'Europe/Prague';
