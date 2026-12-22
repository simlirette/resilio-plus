-- Saved sessions ("My sessions" in BASE, "+ New session" → CREATE): a lifting or HYROX session the athlete builds
-- once and copies into a planned or live log when used. The coach never reads them.
create table public.session_templates (
  athlete_id uuid not null references public.athletes (id) on delete cascade,
  id         text not null,                    -- t_<uuid>
  kind       text not null check (kind in ('strength', 'hyrox')),
  title      text not null default '',
  payload    jsonb not null default '{}'::jsonb, -- same shape as session_logs.payload (targets as values)
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(), -- client edit time (LWW key)
  created_at timestamptz not null default now(),
  primary key (athlete_id, id)
);

create function public.session_templates_lww() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end
$$;
create trigger session_templates_lww before update on public.session_templates
  for each row execute function public.session_templates_lww();

grant select, insert, update on public.session_templates to authenticated;
grant all on public.session_templates to service_role;

alter table public.session_templates enable row level security;

create policy templates_select_own on public.session_templates for select to authenticated
  using (athlete_id in (select public.my_athlete_ids()));
create policy templates_insert_own on public.session_templates for insert to authenticated
  with check (athlete_id in (select public.my_athlete_ids()));
create policy templates_update_own on public.session_templates for update to authenticated
  using (athlete_id in (select public.my_athlete_ids()))
  with check (athlete_id in (select public.my_athlete_ids()));
