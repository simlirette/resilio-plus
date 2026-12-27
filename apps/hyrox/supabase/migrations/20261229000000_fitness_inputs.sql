-- Fitness inputs (docs/design/hyrox-ui/scores/phase-3-fitness.md): one row a day, written by the coach
-- (`resilio app fitness`, service role) and read by the app for the Fitness score: the running estimate (VDOT,
-- treated as VO2max), the race time it gives at the goal's distance, and the max heart rate with its date.
-- The app only reads its own rows.

create table public.fitness_inputs (
  athlete_id    uuid not null references public.athletes (id) on delete cascade,
  day           date not null,
  vdot          numeric(4, 1) not null check (vdot between 30 and 85),
  confidence    text not null check (confidence in ('high', 'medium', 'low')),
  source        text not null check (source in ('coach_estimate', 'garmin')),   -- garmin arrives in phase 4
  race_distance text not null check (race_distance in ('5k', '10k', 'half_marathon', 'marathon')),
  race_time_s   int check (race_time_s between 600 and 36000),
  max_hr        int check (max_hr between 120 and 220),                          -- second-highest session max, 12 months
  max_hr_day    date,
  updated_at    timestamptz not null default now(),
  primary key (athlete_id, day)
);

revoke all on public.fitness_inputs from anon, authenticated;
grant select on public.fitness_inputs to authenticated;
grant all on public.fitness_inputs to service_role;
alter table public.fitness_inputs enable row level security;
create policy fitness_inputs_own on public.fitness_inputs for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
