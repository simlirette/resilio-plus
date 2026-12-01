-- Run actions (CANCEL · LOG · MOVE).
-- session_overrides: the athlete moves a planned session to another day. Kept apart from plan_sessions so
-- the coach's weekly push never overwrites it; the app shows plan + overrides, the coach reads both.
-- strava_tokens: the Strava refresh/access token the `strava` Edge Function uses (seeded from the
-- STRAVA_REFRESH_TOKEN secret, rotated tokens saved here). Service role only: no grant, no policy.

create table public.session_overrides (
  athlete_id         uuid not null references public.athletes (id) on delete cascade,
  planned_session_id text not null,          -- no FK: survives a regenerated week
  new_date           date not null,          -- = the planned date when moved back
  moved_at           timestamptz not null,
  note               text not null default '',
  deleted            boolean not null default false,
  updated_at         timestamptz not null default now(),  -- client edit time (LWW key)
  primary key (athlete_id, planned_session_id)
);

create function public.session_overrides_lww() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end
$$;
create trigger session_overrides_lww before update on public.session_overrides
  for each row execute function public.session_overrides_lww();

create table public.strava_tokens (
  athlete_id    uuid primary key references public.athletes (id) on delete cascade,
  refresh_token text not null,
  access_token  text,
  expires_at    bigint,                      -- epoch seconds
  updated_at    timestamptz not null default now()
);

revoke all on public.session_overrides, public.strava_tokens from anon, authenticated;
grant select, insert, update on public.session_overrides to authenticated;
grant all on public.session_overrides, public.strava_tokens to service_role;

alter table public.session_overrides enable row level security;
alter table public.strava_tokens     enable row level security;

create policy overrides_select_own on public.session_overrides for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy overrides_insert_own on public.session_overrides for insert to authenticated
  with check (athlete_id in (select public.my_athlete_ids()));
create policy overrides_update_own on public.session_overrides for update to authenticated
  using (athlete_id in (select public.my_athlete_ids()))
  with check (athlete_id in (select public.my_athlete_ids()));
