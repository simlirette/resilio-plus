-- Garmin (docs/design/hyrox-ui/scores/phase-4-connections.md, part B).
-- provider_keys: the athlete's Garmin Personal API key, pasted once in the app and stored by the `connections`
-- function after a successful test. Service role only, like polar_tokens: the app can never read it back.
-- fitness_inputs.vo2max: Garmin's daily VO2max (morning schedule). A day may now hold only Garmin's value, so the
-- coach's columns become optional; at least one of the two values is required.

create table public.provider_keys (
  athlete_id      uuid not null references public.athletes (id) on delete cascade,
  provider        text not null check (provider in ('garmin')),
  secret          text not null check (char_length(secret) between 1 and 2000),
  created_at      timestamptz not null default now(),
  last_ok_at      timestamptz,
  last_error_kind text check (last_error_kind in ('expired', 'no_answer', 'rate_limited')),
  primary key (athlete_id, provider)
);
revoke all on public.provider_keys from anon, authenticated;
grant all on public.provider_keys to service_role;
alter table public.provider_keys enable row level security;   -- no policy: only the service role

alter table public.fitness_inputs
  add column vo2max numeric(4, 1) check (vo2max between 10 and 100),
  alter column vdot drop not null,
  alter column confidence drop not null,
  alter column source drop not null,
  alter column race_distance drop not null,
  add constraint fitness_inputs_has_a_value check (vdot is not null or vo2max is not null);
