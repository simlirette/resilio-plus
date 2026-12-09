-- Wellness in the cloud (spec 2026-12-07-app-wellness-cloud-design.md). The `wellness` Edge Function
-- fetches Polar AccessLink + Intervals.icu, writes wellness_raw, resolves wellness_days. The app and the
-- coach CLI read; only the service role writes. polar_tokens is service-role only.

create table public.polar_tokens (
  athlete_id    uuid primary key references public.athletes (id) on delete cascade,
  access_token  text not null,
  polar_user_id text not null,
  obtained_at   timestamptz not null,
  expires_at    timestamptz
);
revoke all on public.polar_tokens from anon, authenticated;
grant all on public.polar_tokens to service_role;
alter table public.polar_tokens enable row level security;   -- no policy: only the service role

create table public.wellness_raw (
  athlete_id  uuid not null references public.athletes (id) on delete cascade,
  source      text not null check (source in ('polar', 'intervals')),
  day         date not null,
  grp         text not null check (grp in ('sleep', 'nightly_recharge', 'activity', 'wellness')),
  vals        jsonb not null,
  provider_id text,
  device      text,
  fetched_at  timestamptz,
  primary key (athlete_id, source, day, grp)
);

create table public.wellness_days (
  athlete_id  uuid not null references public.athletes (id) on delete cascade,
  day         date not null,
  vals        jsonb not null,
  src         jsonb not null,
  rejected    jsonb not null default '{}'::jsonb,
  resolved_at timestamptz not null,
  primary key (athlete_id, day)
);

create table public.wellness_sync_state (
  athlete_id      uuid not null references public.athletes (id) on delete cascade,
  source          text not null check (source in ('polar', 'intervals')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error      text,
  primary key (athlete_id, source)
);

revoke all on public.wellness_raw, public.wellness_days, public.wellness_sync_state from anon, authenticated;
grant select on public.wellness_raw, public.wellness_days, public.wellness_sync_state to authenticated;
grant all on public.wellness_raw, public.wellness_days, public.wellness_sync_state to service_role;
alter table public.wellness_raw        enable row level security;
alter table public.wellness_days       enable row level security;
alter table public.wellness_sync_state enable row level security;
create policy wellness_raw_own on public.wellness_raw for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy wellness_days_own on public.wellness_days for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy wellness_sync_state_own on public.wellness_sync_state for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));

-- Morning schedule. The function URL and the cron secret live in Vault (set once by the athlete, never
-- in the repo): vault secrets 'wellness_function_url' and 'wellness_cron_secret'. Missing → no-op.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create function public.wellness_cron_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  fn_url text;
  secret text;
begin
  select decrypted_secret into fn_url from vault.decrypted_secrets where name = 'wellness_function_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'wellness_cron_secret';
  if fn_url is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := fn_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{}'::jsonb
  );
end $$;
revoke all on function public.wellness_cron_tick() from public, anon, authenticated;

select cron.schedule('wellness-morning', '0 5,7,9 * * *', 'select public.wellness_cron_tick()');
