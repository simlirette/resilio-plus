-- A session the athlete plans for a later day (BASE "+ Plan a session"): status 'planned' until START.
alter table public.session_logs drop constraint session_logs_status_check;
alter table public.session_logs add constraint session_logs_status_check
  check (status in ('planned', 'in_progress', 'done', 'missed'));
