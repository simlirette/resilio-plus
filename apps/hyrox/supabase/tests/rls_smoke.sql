-- RLS + last-write-wins smoke test. Runs in one transaction and rolls back (leaves no data).
-- Local:  docker exec -i supabase_db_hyrox psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rls_smoke.sql
-- Hosted: docker run --rm -i postgres:17 psql "<db url>" -v ON_ERROR_STOP=1 < supabase/tests/rls_smoke.sql
-- Any failed check raises an exception; success prints "RLS smoke: all checks passed".

begin;

insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'rls-a@test.invalid', 'authenticated', 'authenticated'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'rls-b@test.invalid', 'authenticated', 'authenticated');
insert into public.athletes (id, auth_user_id, name) values
  ('11111111-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'A'),
  ('11111111-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002', 'B');
insert into public.plan_meta (athlete_id, plan_id) values
  ('11111111-0000-4000-8000-000000000001', 'pA'), ('11111111-0000-4000-8000-000000000002', 'pB');
insert into public.plan_sessions (athlete_id, id, plan_id, week_number, date, kind, title, payload) values
  ('11111111-0000-4000-8000-000000000001', 's_a', 'pA', 1, '2026-11-30', 'strength', 'A legs', '{}'),
  ('11111111-0000-4000-8000-000000000002', 's_b', 'pB', 1, '2026-11-30', 'strength', 'B legs', '{}');
insert into public.session_logs (athlete_id, id, date, kind, status, notes, updated_at) values
  ('11111111-0000-4000-8000-000000000001', 'log_a', '2026-11-30', 'run', 'done', 'orig', '2026-11-30T10:00:00Z'),
  ('11111111-0000-4000-8000-000000000002', 'log_b', '2026-11-30', 'run', 'done', 'orig', '2026-11-30T10:00:00Z');
insert into public.session_overrides (athlete_id, planned_session_id, new_date, moved_at, updated_at) values
  ('11111111-0000-4000-8000-000000000002', 'w_b', '2026-12-02', '2026-12-01T08:00:00Z', '2026-12-01T08:00:00Z');
insert into public.strava_tokens (athlete_id, refresh_token) values ('11111111-0000-4000-8000-000000000001', 'secret-a');
insert into public.athlete_profile (athlete_id, birth_date, injury) values ('11111111-0000-4000-8000-000000000002', '1986-01-01', 'B knee');
insert into public.body_weights (athlete_id, day, kg) values ('11111111-0000-4000-8000-000000000002', '2026-12-01', 90);
insert into public.fitness_inputs (athlete_id, day, vdot, confidence, source, race_distance, race_time_s, max_hr, max_hr_day) values
  ('11111111-0000-4000-8000-000000000001', '2026-12-20', 46, 'medium', 'coach_estimate', '10k', 2665, 196, '2026-12-06'),
  ('11111111-0000-4000-8000-000000000002', '2026-12-20', 52, 'high', 'coach_estimate', '5k', 1200, null, null);
do $$ begin
  begin
    insert into public.fitness_inputs (athlete_id, day, vdot, confidence, source, race_distance)
      values ('11111111-0000-4000-8000-000000000001', '2026-12-21', 46, 'medium', 'watch', '10k');
    raise exception 'FAIL: fitness source watch accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.fitness_inputs (athlete_id, day, vdot, confidence, source, race_distance, max_hr)
      values ('11111111-0000-4000-8000-000000000001', '2026-12-21', 46, 'medium', 'coach_estimate', '10k', 250);
    raise exception 'FAIL: max_hr 250 accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.fitness_inputs (athlete_id, day, vdot, confidence, source, race_distance)
      values ('11111111-0000-4000-8000-000000000001', '2026-12-21', 46, 'medium', 'coach_estimate', 'hyrox');
    raise exception 'FAIL: race distance hyrox accepted';
  exception when check_violation then null;
  end;
end $$;

insert into public.provider_keys (athlete_id, provider, secret) values ('11111111-0000-4000-8000-000000000001', 'garmin', 'garmin-key-a');
insert into public.fitness_inputs (athlete_id, day, vo2max) values ('11111111-0000-4000-8000-000000000001', '2026-12-25', 46);
do $$ begin
  begin
    insert into public.fitness_inputs (athlete_id, day) values ('11111111-0000-4000-8000-000000000001', '2026-12-26');
    raise exception 'FAIL: a fitness row with neither vdot nor vo2max accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.provider_keys (athlete_id, provider, secret) values ('11111111-0000-4000-8000-000000000001', 'whoop', 'k');
    raise exception 'FAIL: provider whoop accepted';
  exception when check_violation then null;
  end;
  -- sign-in states (part C): only a SHA-256 hex is accepted, never a raw state
  begin
    insert into public.oauth_states (state_hash, athlete_id, provider, return_to, expires_at)
      values ('raw-state-value', '11111111-0000-4000-8000-000000000001', 'polar', 'https://hyrox-theta.vercel.app', now());
    raise exception 'FAIL: a raw state accepted';
  exception when check_violation then null;
  end;
end $$;
insert into public.oauth_states (state_hash, athlete_id, provider, return_to, expires_at)
  values (repeat('a', 64), '11111111-0000-4000-8000-000000000001', 'strava', 'https://hyrox-theta.vercel.app', now() + interval '10 minutes');

-- ---- as athlete A ----
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$ begin
  if (select count(*) from public.athletes) <> 1 then raise exception 'FAIL athletes: A sees other athletes'; end if;
  if (select count(*) from public.plan_meta) <> 1 then raise exception 'FAIL plan_meta visibility'; end if;
  if exists (select 1 from public.plan_sessions where id = 's_b') then raise exception 'FAIL plan_sessions: A sees B'; end if;
  if exists (select 1 from public.session_logs where id = 'log_b') then raise exception 'FAIL session_logs: A sees B'; end if;
  if not exists (select 1 from public.session_logs where id = 'log_a') then raise exception 'FAIL session_logs: A cannot see own'; end if;
end $$;

-- own insert works, insert for B is refused
insert into public.session_logs (athlete_id, id, date, kind, status)
  values ('11111111-0000-4000-8000-000000000001', 'log_a2', '2026-12-01', 'strength', 'in_progress');
do $$ begin
  begin
    insert into public.session_logs (athlete_id, id, date, kind, status)
      values ('11111111-0000-4000-8000-000000000002', 'evil', '2026-11-30', 'run', 'done');
    raise exception 'FAIL: A inserted a log for B';
  exception when insufficient_privilege then null;
  end;
end $$;

-- last-write-wins: stale update skipped, newer update applied
update public.session_logs set notes = 'stale', updated_at = '2026-11-30T09:00:00Z' where id = 'log_a';
do $$ begin
  if (select notes from public.session_logs where id = 'log_a') <> 'orig' then raise exception 'FAIL: stale update applied'; end if;
end $$;
update public.session_logs set notes = 'newer', updated_at = '2026-11-30T11:00:00Z' where id = 'log_a';
do $$ begin
  if (select notes from public.session_logs where id = 'log_a') <> 'newer' then raise exception 'FAIL: newer update not applied'; end if;
end $$;

-- upsert path the app uses (insert ... on conflict do update)
insert into public.session_logs (athlete_id, id, date, kind, status, notes, updated_at)
  values ('11111111-0000-4000-8000-000000000001', 'log_a', '2026-11-30', 'run', 'done', 'upserted', '2026-11-30T12:00:00Z')
  on conflict (athlete_id, id) do update set notes = excluded.notes, updated_at = excluded.updated_at;
do $$ begin
  if (select notes from public.session_logs where id = 'log_a') <> 'upserted' then raise exception 'FAIL: upsert not applied'; end if;
end $$;

-- A cannot touch B's log, cannot delete, cannot write the plan
update public.session_logs set notes = 'hacked' where id = 'log_b';
do $$ begin
  begin
    delete from public.session_logs where id = 'log_a';
    raise exception 'FAIL: delete allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.plan_sessions (athlete_id, id, plan_id, week_number, date, kind, title, payload)
      values ('11111111-0000-4000-8000-000000000001', 's_x', 'pA', 1, '2026-11-30', 'run', 'x', '{}');
    raise exception 'FAIL: app wrote the plan';
  exception when insufficient_privilege then null;
  end;
end $$;

-- feedback: own ok, other refused
insert into public.app_feedback (athlete_id, text, screen) values ('11111111-0000-4000-8000-000000000001', 'note', 'today');
do $$ begin
  begin
    insert into public.app_feedback (athlete_id, text) values ('11111111-0000-4000-8000-000000000002', 'x');
    raise exception 'FAIL: feedback for B';
  exception when insufficient_privilege then null;
  end;
end $$;

-- overrides (moves): own upsert + LWW, B's invisible, none for B; strava_tokens never readable
insert into public.session_overrides (athlete_id, planned_session_id, new_date, moved_at, updated_at)
  values ('11111111-0000-4000-8000-000000000001', 'w_a', '2026-12-03', '2026-12-01T08:00:00Z', '2026-12-01T08:00:00Z')
  on conflict (athlete_id, planned_session_id) do update set new_date = excluded.new_date, updated_at = excluded.updated_at;
update public.session_overrides set new_date = '2026-12-04', updated_at = '2026-12-01T07:00:00Z' where planned_session_id = 'w_a';
do $$ begin
  if (select new_date from public.session_overrides where planned_session_id = 'w_a') <> '2026-12-03' then raise exception 'FAIL: stale move applied'; end if;
  if exists (select 1 from public.session_overrides where planned_session_id = 'w_b') then raise exception 'FAIL overrides: A sees B'; end if;
  begin
    insert into public.session_overrides (athlete_id, planned_session_id, new_date, moved_at)
      values ('11111111-0000-4000-8000-000000000002', 'evil', '2026-12-03', now());
    raise exception 'FAIL: A moved a session for B';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.strava_tokens;
    raise exception 'FAIL: athlete can read strava_tokens';
  exception when insufficient_privilege then null;
  end;
end $$;

-- fitness inputs (phase 3): read own rows only, never write
do $$ begin
  if (select count(*) from public.fitness_inputs) <> 2 then raise exception 'FAIL fitness_inputs: A sees B'; end if;
  if (select vdot from public.fitness_inputs where day = '2026-12-20') <> 46 then raise exception 'FAIL fitness_inputs: own row'; end if;
  if (select vo2max from public.fitness_inputs where day = '2026-12-25') <> 46 then raise exception 'FAIL fitness_inputs: Garmin row'; end if;
  -- provider keys (phase 4): never readable or writable by the athlete, own row included
  begin
    perform 1 from public.provider_keys;
    raise exception 'FAIL: athlete can read provider_keys';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.provider_keys (athlete_id, provider, secret) values ('11111111-0000-4000-8000-000000000001', 'garmin', 'x');
    raise exception 'FAIL: athlete can write provider_keys';
  exception when insufficient_privilege then null;
  end;
  -- sign-in states (part C): server only, own rows included
  begin
    perform 1 from public.oauth_states;
    raise exception 'FAIL: athlete can read oauth_states';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.oauth_states set used_at = null;
    raise exception 'FAIL: athlete can write oauth_states';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.fitness_inputs (athlete_id, day, vdot, confidence, source, race_distance)
      values ('11111111-0000-4000-8000-000000000001', '2026-12-22', 60, 'high', 'coach_estimate', '10k');
    raise exception 'FAIL: athlete can write fitness_inputs';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.fitness_inputs set vdot = 80;
    raise exception 'FAIL: athlete can update fitness_inputs';
  exception when insufficient_privilege then null;
  end;
end $$;

-- profile + body weights (phase 2): own row only, values checked, one weight per day, no delete
insert into public.athlete_profile (athlete_id, birth_date, train_days, max_session_min, training_place, injury)
  values ('11111111-0000-4000-8000-000000000001', '2002-05-10', '{monday,wednesday}', 90, 'gym', '');
update public.athlete_profile set weight_unit = 'lbs', updated_at = now() where athlete_id = '11111111-0000-4000-8000-000000000001';
update public.athlete_profile set injury = 'hacked' where athlete_id = '11111111-0000-4000-8000-000000000002';
insert into public.body_weights (athlete_id, day, kg) values ('11111111-0000-4000-8000-000000000001', '2026-12-20', 75);
insert into public.body_weights (athlete_id, day, kg) values ('11111111-0000-4000-8000-000000000001', '2026-12-20', 74.84)
  on conflict (athlete_id, day) do update set kg = excluded.kg, updated_at = excluded.updated_at;
do $$ begin
  if (select count(*) from public.athlete_profile) <> 1 then raise exception 'FAIL athlete_profile: A sees B'; end if;
  if (select weight_unit from public.athlete_profile) <> 'lbs' then raise exception 'FAIL athlete_profile: own update'; end if;
  if (select count(*) from public.body_weights) <> 1 then raise exception 'FAIL body_weights: A sees B or two rows a day'; end if;
  if (select kg from public.body_weights) <> 74.84 then raise exception 'FAIL body_weights: second save did not replace (2 decimals)'; end if;
  begin
    insert into public.athlete_profile (athlete_id) values ('11111111-0000-4000-8000-000000000002')
      on conflict (athlete_id) do nothing;
    raise exception 'FAIL: A wrote a profile for B';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.body_weights (athlete_id, day, kg) values ('11111111-0000-4000-8000-000000000002', '2026-12-02', 80);
    raise exception 'FAIL: A wrote a weight for B';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.body_weights where day = '2026-12-20';
    raise exception 'FAIL: body weight delete allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.athlete_profile set birth_date = '1850-01-01';
    raise exception 'FAIL: birth date 1850 accepted';
  exception when check_violation then null;
  end;
  begin
    update public.athlete_profile set weight_unit = 'stone';
    raise exception 'FAIL: weight unit stone accepted';
  exception when check_violation then null;
  end;
  begin
    update public.athlete_profile set max_session_min = 200;
    raise exception 'FAIL: 200 min accepted';
  exception when check_violation then null;
  end;
  begin
    update public.athlete_profile set training_place = 'home';
    raise exception 'FAIL: place home accepted';
  exception when check_violation then null;
  end;
  begin
    update public.athlete_profile set train_days = '{funday}';
    raise exception 'FAIL: day funday accepted';
  exception when check_violation then null;
  end;
  begin
    update public.athlete_profile set injury = repeat('x', 301);
    raise exception 'FAIL: 301-character injury accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.body_weights (athlete_id, day, kg) values ('11111111-0000-4000-8000-000000000001', '2026-12-21', 20);
    raise exception 'FAIL: 20 kg accepted';
  exception when check_violation then null;
  end;
end $$;

-- ---- anonymous: nothing ----
reset role;
set local role anon;
do $$ begin
  begin
    perform 1 from public.session_logs;
    raise exception 'FAIL: anon can read logs';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
do $$ begin
  if (select notes from public.session_logs where id = 'log_b') <> 'orig' then raise exception 'FAIL: A changed B''s log'; end if;
  if (select injury from public.athlete_profile where athlete_id = '11111111-0000-4000-8000-000000000002') <> 'B knee' then
    raise exception 'FAIL: A changed B''s profile'; end if;
  if (select vdot from public.fitness_inputs where athlete_id = '11111111-0000-4000-8000-000000000001' and day = '2026-12-20') <> 46 then
    raise exception 'FAIL: fitness_inputs changed'; end if;
  raise notice 'RLS smoke: all checks passed';
end $$;

rollback;
