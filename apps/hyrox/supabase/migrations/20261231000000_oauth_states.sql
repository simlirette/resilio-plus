-- Signing in to Polar and Strava from the app (docs/design/hyrox-ui/scores/phase-4-connections.md, part C).
-- The `connections` function stores one row per sign-in address it hands out: the SHA-256 of the random `state` (never
-- the state itself), the athlete, the provider, the app address to come back to and a 10-minute limit. The `oauth`
-- function marks the row used when the provider calls back (UPDATE … WHERE used_at IS NULL, so it works once).
-- Service role only, like polar_tokens and strava_tokens.

create table public.oauth_states (
  state_hash text primary key check (state_hash ~ '^[0-9a-f]{64}$'),
  athlete_id uuid not null references public.athletes (id) on delete cascade,
  provider   text not null check (provider in ('polar', 'strava')),
  return_to  text not null check (char_length(return_to) between 1 and 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index oauth_states_athlete on public.oauth_states (athlete_id, created_at);

revoke all on public.oauth_states from anon, authenticated;
grant all on public.oauth_states to service_role;
alter table public.oauth_states enable row level security;   -- no policy: only the service role
