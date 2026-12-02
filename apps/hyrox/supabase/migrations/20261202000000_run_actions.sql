-- Run actions (CANCEL · LOG · MOVE).
-- session_overrides: the athlete moves a planned session to another day. Kept apart from plan_sessions so
-- the coach's weekly push never overwrites it; the app shows plan + overrides, the coach reads both.
-- strava_tokens: the one place the athlete's Strava tokens live. The `strava` Edge Function and the
-- coach CLI (`resilio sync`) both read the current token here and write back any new one Strava
-- returns. A refresh holds a short lock (strava_token_claim → refresh → strava_token_save, or
-- strava_token_release on failure) so two clients never refresh at once. Service role only.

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
  version       bigint not null default 0,   -- +1 on every saved refresh
  lock_owner    text,                        -- who is refreshing now
  lock_until    timestamptz,                 -- the lock expires by itself (a crashed client)
  updated_at    timestamptz not null default now()
);

-- Take the refresh lock: the row comes back when the caller now holds it (free, expired, or already
-- its own), nothing when another client holds it. Server time decides, not the callers' clocks.
create function public.strava_token_claim(p_athlete uuid, p_owner text, p_seconds integer default 60)
returns setof public.strava_tokens
language sql set search_path = '' as $$
  update public.strava_tokens
     set lock_owner = p_owner, lock_until = now() + make_interval(secs => p_seconds)
   where athlete_id = p_athlete
     and (lock_owner is null or lock_until < now() or lock_owner = p_owner)
  returning *;
$$;

-- Save a refreshed token and drop the lock. False (nothing written) when the caller lost the lock.
create function public.strava_token_save(p_athlete uuid, p_owner text, p_refresh text, p_access text, p_expires bigint)
returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.strava_tokens
     set refresh_token = p_refresh, access_token = p_access, expires_at = p_expires, version = version + 1,
         lock_owner = null, lock_until = null, updated_at = now()
   where athlete_id = p_athlete and lock_owner = p_owner;
  return found;
end
$$;

-- Drop the lock without saving (the refresh failed).
create function public.strava_token_release(p_athlete uuid, p_owner text)
returns void
language sql set search_path = '' as $$
  update public.strava_tokens set lock_owner = null, lock_until = null
   where athlete_id = p_athlete and lock_owner = p_owner;
$$;

-- A new Strava authorization (resilio auth exchange) or the one-time seed: replaces the tokens.
create function public.strava_token_put(p_athlete uuid, p_refresh text, p_access text, p_expires bigint, p_only_if_missing boolean default false)
returns boolean
language plpgsql set search_path = '' as $$
begin
  if p_only_if_missing then
    insert into public.strava_tokens (athlete_id, refresh_token, access_token, expires_at)
    values (p_athlete, p_refresh, p_access, p_expires) on conflict (athlete_id) do nothing;
  else
    insert into public.strava_tokens (athlete_id, refresh_token, access_token, expires_at)
    values (p_athlete, p_refresh, p_access, p_expires)
    on conflict (athlete_id) do update set refresh_token = excluded.refresh_token, access_token = excluded.access_token,
      expires_at = excluded.expires_at, version = public.strava_tokens.version + 1, lock_owner = null, lock_until = null,
      updated_at = now();
  end if;
  return found;
end
$$;

revoke all on public.session_overrides, public.strava_tokens from anon, authenticated;
revoke all on function public.strava_token_claim(uuid, text, integer), public.strava_token_save(uuid, text, text, text, bigint),
  public.strava_token_release(uuid, text), public.strava_token_put(uuid, text, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.strava_token_claim(uuid, text, integer), public.strava_token_save(uuid, text, text, text, bigint),
  public.strava_token_release(uuid, text), public.strava_token_put(uuid, text, text, bigint, boolean) to service_role;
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
