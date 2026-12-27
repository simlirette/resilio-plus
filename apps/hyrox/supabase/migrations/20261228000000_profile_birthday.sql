-- Profile follow-up (athlete's request 2026-12-27): a birthday instead of an age (set once, the age is worked out from
-- it), a kg / lbs choice for body weight, and weights kept with 2 decimals so a weight typed in lbs reads back as typed.

alter table public.athlete_profile
  add column birth_date date check (birth_date between date '1900-01-01' and date '2100-01-01'),
  add column weight_unit text not null default 'kg' check (weight_unit in ('kg', 'lbs')),
  drop column age;

alter table public.body_weights alter column kg type numeric(6, 2);
