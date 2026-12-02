-- Strava token lock smoke test: one transaction, rolled back.
-- Local:  docker exec -i supabase_db_hyrox psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/strava_token_lock.sql
begin;
insert into auth.users (id, email, aud, role) values ('aaaaaaaa-0000-4000-8000-0000000000a1', 'lock@test.invalid', 'authenticated', 'authenticated');
insert into public.athletes (id, auth_user_id, name) values ('11111111-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'L');

set local role service_role;
do $$
declare a uuid := '11111111-0000-4000-8000-0000000000a1';
begin
  -- seed once: a second seed never overwrites
  if not public.strava_token_put(a, 'r0', 'a0', 100, true) then raise exception 'FAIL: seed'; end if;
  perform public.strava_token_put(a, 'other', 'other', 1, true);
  if (select refresh_token from public.strava_tokens where athlete_id = a) <> 'r0' then raise exception 'FAIL: seed overwrote'; end if;

  -- edge claims; cli cannot claim while edge holds it; cli cannot save without the lock
  if not exists (select 1 from public.strava_token_claim(a, 'edge', 60)) then raise exception 'FAIL: edge claim'; end if;
  if exists (select 1 from public.strava_token_claim(a, 'cli', 60)) then raise exception 'FAIL: cli claimed a held lock'; end if;
  if public.strava_token_save(a, 'cli', 'bad', 'bad', 1) then raise exception 'FAIL: save without the lock'; end if;
  -- edge saves: tokens + version, lock dropped; cli can claim now
  if not public.strava_token_save(a, 'edge', 'r1', 'a1', 200) then raise exception 'FAIL: edge save'; end if;
  if (select (refresh_token, version, lock_owner) from public.strava_tokens where athlete_id = a) is distinct from ('r1'::text, 1::bigint, null::text)
    then raise exception 'FAIL: saved row'; end if;
  if not exists (select 1 from public.strava_token_claim(a, 'cli', 60)) then raise exception 'FAIL: cli claim after save'; end if;
  perform public.strava_token_release(a, 'cli');
  if (select lock_owner from public.strava_tokens where athlete_id = a) is not null then raise exception 'FAIL: release'; end if;

  -- an expired lock (crashed client) can be taken over
  update public.strava_tokens set lock_owner = 'dead', lock_until = now() - interval '1 second' where athlete_id = a;
  if not exists (select 1 from public.strava_token_claim(a, 'cli', 60)) then raise exception 'FAIL: expired lock not taken'; end if;

  -- a new authorization replaces everything and drops the lock
  perform public.strava_token_put(a, 'r9', 'a9', 900, false);
  if (select (refresh_token, lock_owner) from public.strava_tokens where athlete_id = a) is distinct from ('r9'::text, null::text)
    then raise exception 'FAIL: put'; end if;
end $$;

-- the athlete's login can neither read the tokens nor call the lock functions
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
do $$ begin
  begin perform 1 from public.strava_tokens; raise exception 'FAIL: athlete reads tokens';
  exception when insufficient_privilege then null; end;
  begin perform public.strava_token_claim('11111111-0000-4000-8000-0000000000a1', 'x', 60); raise exception 'FAIL: athlete claims';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin raise notice 'Strava token lock: all checks passed'; end $$;
rollback;
