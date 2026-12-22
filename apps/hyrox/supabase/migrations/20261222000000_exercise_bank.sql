-- Exercise bank (spec 2026-12-22-app-exercise-bank-extra-run-plan-ahead-design.md): one list of exercises
-- (Hevy catalog + extracted ENDUR exercises) with muscles and equipment. Written by the coach CLI
-- (`resilio app bank push`, service role); the app only reads it.

create table public.exercise_bank (
  id             text primary key,
  name           text not null unique,
  aliases        text[] not null default '{}',
  primary_muscle text,
  other_muscles  text[] not null default '{}',
  equipment      text[] not null default '{}',
  kind           text not null check (kind in ('strength', 'cardio', 'warmup', 'mobility')),
  updated_at     timestamptz not null default now()
);
revoke all on public.exercise_bank from anon, authenticated;
grant select on public.exercise_bank to authenticated;
grant all on public.exercise_bank to service_role;
alter table public.exercise_bank enable row level security;
create policy exercise_bank_read on public.exercise_bank for select to authenticated using (true);
