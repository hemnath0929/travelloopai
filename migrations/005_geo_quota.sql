-- Shared, fail-closed reservation budget for serverless map API requests.
-- Units are conservative internal reservations, not a provider invoice.
-- Browser tile traffic is separate and still requires provider-side restrictions.
begin;
create schema if not exists travelloop_private;
revoke all on schema travelloop_private from public, anon, authenticated;
create table if not exists travelloop_private.geo_global (
  singleton boolean primary key default true check(singleton),
  day date not null,
  units integer not null check(units >= 0)
);
insert into travelloop_private.geo_global(singleton,day,units)
values (true,(now() at time zone 'UTC')::date,0)
on conflict (singleton) do nothing;
create table if not exists travelloop_private.geo_user (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day date not null,
  units integer not null check(units >= 0),
  minute_bucket timestamptz not null,
  requests integer not null check(requests >= 0)
);
revoke all on all tables in schema travelloop_private from public, anon, authenticated;
alter table travelloop_private.geo_global enable row level security;
alter table travelloop_private.geo_user enable row level security;

create or replace function public.consume_geoapify_quota(p_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  current_day date := (clock_timestamp() at time zone 'UTC')::date;
  current_minute timestamptz := date_trunc('minute', clock_timestamp());
  cost integer;
  g travelloop_private.geo_global%rowtype;
  u travelloop_private.geo_user%rowtype;
begin
  if uid is null then return false; end if;
  cost := case p_kind when 'places' then 5 when 'route' then 12 when 'matrix' then 30 else null end;
  if cost is null then return false; end if;
  -- Serialize reservations across all instances. Re-read clock after waiting so
  -- a transaction queued over midnight cannot reset a newer day's budget.
  select * into strict g from travelloop_private.geo_global where singleton=true for update;
  current_day := (clock_timestamp() at time zone 'UTC')::date;
  current_minute := date_trunc('minute', clock_timestamp());
  if g.day <> current_day then
    update travelloop_private.geo_global set day=current_day,units=0 where singleton=true;
    delete from travelloop_private.geo_user where day < current_day;
    g.units := 0;
  end if;
  if g.units + cost > 1500 then return false; end if;
  insert into travelloop_private.geo_user(user_id,day,units,minute_bucket,requests)
  values(uid,current_day,0,current_minute,0)
  on conflict(user_id) do nothing;
  select * into strict u from travelloop_private.geo_user where user_id=uid for update;
  if u.day <> current_day then u.units := 0; u.requests := 0; end if;
  if u.minute_bucket <> current_minute then u.requests := 0; end if;
  if u.units + cost > 120 or u.requests >= 5 then return false; end if;
  update travelloop_private.geo_user set day=current_day, units=u.units+cost,
    minute_bucket=current_minute, requests=u.requests+1 where user_id=uid;
  update travelloop_private.geo_global set units=g.units+cost where singleton=true;
  return true;
end;
$$;
revoke all on function public.consume_geoapify_quota(text) from public, anon;
grant execute on function public.consume_geoapify_quota(text) to authenticated;
commit;
