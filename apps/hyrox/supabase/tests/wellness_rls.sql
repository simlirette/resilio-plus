-- Wellness RLS test. One transaction, rolled back.
-- Local:  docker exec -i supabase_db_hyrox psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/wellness_rls.sql
begin;
insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'w-a@test.invalid', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'w-b@test.invalid', 'authenticated', 'authenticated');
insert into public.athletes (id, auth_user_id, name) values
  ('11111111-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'A'),
  ('11111111-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-0000000000a2', 'B');
insert into public.wellness_days (athlete_id, day, vals, src, resolved_at) values
  ('11111111-0000-4000-8000-0000000000a1', '2030-01-02', '{"hrv": 60}', '{"hrv": "polar"}', now()),
  ('11111111-0000-4000-8000-0000000000a2', '2030-01-02', '{"hrv": 70}', '{"hrv": "polar"}', now());
insert into public.wellness_raw (athlete_id, source, day, grp, vals) values
  ('11111111-0000-4000-8000-0000000000a1', 'polar', '2030-01-02', 'nightly_recharge', '{"hrv": 60}');
insert into public.wellness_sync_state (athlete_id, source, last_success_at) values
  ('11111111-0000-4000-8000-0000000000a1', 'polar', now());
insert into public.polar_tokens (athlete_id, access_token, polar_user_id, obtained_at) values
  ('11111111-0000-4000-8000-0000000000a1', 'secret-token', '1', now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.wellness_days) <> 1 then raise exception 'A must see exactly its own wellness_days'; end if;
  if (select count(*) from public.wellness_raw) <> 1 then raise exception 'A must see its own wellness_raw'; end if;
  if (select count(*) from public.wellness_sync_state) <> 1 then raise exception 'A must see its own sync state'; end if;
end $$;
do $$ begin
  begin
    perform 1 from public.polar_tokens;
    raise exception 'polar_tokens must not be readable by authenticated';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.wellness_days (athlete_id, day, vals, src, resolved_at)
      values ('11111111-0000-4000-8000-0000000000a1', '2030-01-03', '{}', '{}', now());
    raise exception 'authenticated must not write wellness_days';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.wellness_cron_tick();
    raise exception 'authenticated must not run the cron tick';
  exception when insufficient_privilege then null;
  end;
end $$;
select 'wellness RLS: all checks passed';
rollback;
