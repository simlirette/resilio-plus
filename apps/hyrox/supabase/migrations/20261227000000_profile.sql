-- Profile (docs/design/hyrox-ui/scores/phase-2-profile.md): what the coach needs to know about the athlete, edited
-- in the app's Profile tab. The app reads, inserts and updates its own rows; the coach (`resilio app profile pull`,
-- service role) copies them into profile.yaml. No delete for the app.

create table public.athlete_profile (
  athlete_id      uuid primary key references public.athletes (id) on delete cascade,
  age             int check (age between 13 and 100),
  -- weekdays he can train; null = not set yet
  train_days      text[] check (train_days <@ array['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']),
  max_session_min int check (max_session_min between 30 and 180),   -- longest session, warm-up included
  training_place  text check (training_place in ('gym', 'hyrox')),
  injury          text not null default '' check (char_length(injury) <= 300),   -- '' = none
  updated_at      timestamptz not null default now()
);

create table public.body_weights (
  athlete_id uuid not null references public.athletes (id) on delete cascade,
  day        date not null,
  kg         numeric(5, 1) not null check (kg between 35 and 200),
  updated_at timestamptz not null default now(),
  primary key (athlete_id, day)                                        -- saving twice on a day replaces it
);

revoke all on public.athlete_profile, public.body_weights from anon, authenticated;
grant select, insert, update on public.athlete_profile, public.body_weights to authenticated;
grant all on public.athlete_profile, public.body_weights to service_role;
alter table public.athlete_profile enable row level security;
alter table public.body_weights    enable row level security;

create policy athlete_profile_select_own on public.athlete_profile for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy athlete_profile_insert_own on public.athlete_profile for insert to authenticated
  with check (athlete_id in (select public.my_athlete_ids()));
create policy athlete_profile_update_own on public.athlete_profile for update to authenticated
  using (athlete_id in (select public.my_athlete_ids()))
  with check (athlete_id in (select public.my_athlete_ids()));

create policy body_weights_select_own on public.body_weights for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy body_weights_insert_own on public.body_weights for insert to authenticated
  with check (athlete_id in (select public.my_athlete_ids()));
create policy body_weights_update_own on public.body_weights for update to authenticated
  using (athlete_id in (select public.my_athlete_ids()))
  with check (athlete_id in (select public.my_athlete_ids()));
