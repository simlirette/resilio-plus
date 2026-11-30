-- HYROX app V1 schema. Spec: docs/superpowers/specs/2026-11-30-hyrox-app-design.md
-- The app (role authenticated) reads its plan and reads/writes its own logs.
-- The coach (service role) writes plans and reads logs; it bypasses RLS.

-- ---------- athletes ----------
create table public.athletes (
  id           uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users (id) on delete set null,
  name         text not null,
  created_at   timestamptz not null default now()
);

create function public.my_athlete_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.athletes where auth_user_id = auth.uid()
$$;
revoke all on function public.my_athlete_ids() from public, anon;
grant execute on function public.my_athlete_ids() to authenticated, service_role;

-- ---------- plan (written by the coach only) ----------
create table public.plan_meta (
  athlete_id uuid primary key references public.athletes (id) on delete cascade,
  plan_id    text not null,
  goal       jsonb not null default '{}'::jsonb,
  phases     jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.plan_weeks (
  athlete_id       uuid not null references public.athletes (id) on delete cascade,
  plan_id          text not null,
  week_number      integer not null,
  start_date       date not null,
  end_date         date not null,
  phase            text not null,
  target_volume_km numeric,
  is_recovery_week boolean not null default false,
  notes            text,
  updated_at       timestamptz not null default now(),
  primary key (athlete_id, plan_id, week_number)
);

create table public.plan_sessions (
  athlete_id  uuid not null references public.athletes (id) on delete cascade,
  id          text not null,                 -- coach id: w_…, s_…, h_…
  plan_id     text not null,
  week_number integer not null,
  date        date not null,
  kind        text not null check (kind in ('run', 'strength', 'hyrox')),
  title       text not null,
  time_of_day text,
  payload     jsonb not null,                -- the coach's session object as-is
  updated_at  timestamptz not null default now(),
  primary key (athlete_id, id)
);
create index plan_sessions_plan_date on public.plan_sessions (athlete_id, plan_id, date);

-- ---------- what happened ----------
create table public.session_logs (
  athlete_id         uuid not null references public.athletes (id) on delete cascade,
  id                 text not null,         -- log_<planned id> | x_<uuid> | hevy_<hevy id>
  planned_session_id text,                  -- no FK: logs survive a regenerated week
  date               date not null,
  kind               text not null check (kind in ('run', 'strength', 'hyrox')),
  title              text not null default '',
  status             text not null check (status in ('in_progress', 'done', 'missed')),
  started_at         timestamptz,
  ended_at           timestamptz,
  rpe                smallint check (rpe between 1 and 10),
  notes              text not null default '',
  flag_for_coach     boolean not null default false,
  source             text not null default 'app' check (source in ('app', 'hevy', 'strava')),
  payload            jsonb not null default '{}'::jsonb,
  deleted            boolean not null default false,
  updated_at         timestamptz not null default now(),  -- set by the client at edit time (LWW key)
  created_at         timestamptz not null default now(),
  primary key (athlete_id, id)
);
create index session_logs_date on public.session_logs (athlete_id, date);
create index session_logs_updated on public.session_logs (athlete_id, updated_at);

-- Last-write-wins: an update older than the stored row is skipped (not an error), so a late
-- outbox flush from another device can never overwrite newer data.
create function public.session_logs_lww() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end
$$;
create trigger session_logs_lww before update on public.session_logs
  for each row execute function public.session_logs_lww();

-- ---------- ✎ app notes ----------
create table public.app_feedback (
  id         uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes (id) on delete cascade,
  text       text not null,
  screen     text,
  created_at timestamptz not null default now()
);

-- ---------- privileges + RLS ----------
revoke all on public.athletes, public.plan_meta, public.plan_weeks, public.plan_sessions,
  public.session_logs, public.app_feedback from anon, authenticated;
grant select on public.athletes, public.plan_meta, public.plan_weeks, public.plan_sessions to authenticated;
grant select, insert, update on public.session_logs to authenticated;
grant select, insert on public.app_feedback to authenticated;
grant all on public.athletes, public.plan_meta, public.plan_weeks, public.plan_sessions,
  public.session_logs, public.app_feedback to service_role;

alter table public.athletes      enable row level security;
alter table public.plan_meta     enable row level security;
alter table public.plan_weeks    enable row level security;
alter table public.plan_sessions enable row level security;
alter table public.session_logs  enable row level security;
alter table public.app_feedback  enable row level security;

create policy athletes_own on public.athletes for select to authenticated
  using (auth_user_id = (select auth.uid()));

create policy plan_meta_own on public.plan_meta for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy plan_weeks_own on public.plan_weeks for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy plan_sessions_own on public.plan_sessions for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));

create policy logs_select_own on public.session_logs for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy logs_insert_own on public.session_logs for insert to authenticated
  with check (athlete_id in (select public.my_athlete_ids()));
create policy logs_update_own on public.session_logs for update to authenticated
  using (athlete_id in (select public.my_athlete_ids()))
  with check (athlete_id in (select public.my_athlete_ids()));

create policy feedback_select_own on public.app_feedback for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy feedback_insert_own on public.app_feedback for insert to authenticated
  with check (athlete_id in (select public.my_athlete_ids()));
