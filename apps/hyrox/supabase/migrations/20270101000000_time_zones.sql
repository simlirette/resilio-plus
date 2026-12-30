-- Zone changes of the athlete: [{"from": "<UTC instant>", "zone": "<IANA>"}]. `timezone` is the zone before the first one.
-- Read by watch-plan, watch-log and the coach, so a past session keeps the day it was done.
alter table public.athletes add column time_zones jsonb;
