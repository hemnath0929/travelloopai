-- Apply to an isolated staging database first; back up and inspect existing
-- policies in production before applying. No existing trip rows are deleted.
begin;

do $$
declare t text; predicate text;
begin
  foreach t in array array['profiles','trips','itinerary','expenses','checklist','notes'] loop
    predicate := case
      when t = 'profiles' then '(auth.uid() = id)'
      when t = 'trips' then '(auth.uid() = user_id)'
      else format('(exists (select 1 from public.trips p where p.id = %I.trip_id and p.user_id = auth.uid()))', t)
    end;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('drop policy if exists travelloop_owner_allow on public.%I', t);
    execute format('drop policy if exists travelloop_owner_guard on public.%I', t);
    -- Restrictive guard also limits any previously existing permissive policy.
    execute format('create policy travelloop_owner_allow on public.%I as permissive for all to authenticated using (%s) with check (%s)', t, predicate, predicate);
    execute format('create policy travelloop_owner_guard on public.%I as restrictive for all to authenticated using (%s) with check (%s)', t, predicate, predicate);
  end loop;
end $$;

-- Existing IDENTITY sequences may require explicit privileges for inserts.
do $$
declare t text; s text;
begin
  foreach t in array array['trips','itinerary','expenses','checklist','notes'] loop
    s := pg_get_serial_sequence('public.' || t, 'id');
    if s is not null then
      execute format('grant usage, select on sequence %s to authenticated', s);
      execute format('revoke all on sequence %s from anon, public', s);
    end if;
  end loop;
end $$;

-- Invoker rights: authenticated database policies still apply. Ownership and
-- auth.uid() are checked within the same transaction, before any changes.
create or replace function public.replace_owned_trip_details(p_trip_id bigint, p_details jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.trips where id = p_trip_id and user_id = auth.uid() for update
  ) then
    raise exception 'Trip not found' using errcode = '42501';
  end if;
  if jsonb_typeof(p_details) is distinct from 'object'
      or (p_details ? 'itinerary' and jsonb_typeof(p_details->'itinerary') is distinct from 'array')
      or (p_details ? 'budget' and jsonb_typeof(p_details->'budget') is distinct from 'array')
      or (p_details ? 'checklist' and jsonb_typeof(p_details->'checklist') is distinct from 'array') then
    raise exception 'Invalid trip details' using errcode = '22023';
  end if;
  if p_details ? 'itinerary' then
    delete from public.itinerary where trip_id = p_trip_id;
    insert into public.itinerary(trip_id, day, time, activity, cost)
    select p_trip_id, (d->>'day')::integer, a->>'time', a->>'name', (a->>'cost')::numeric
    from jsonb_array_elements(p_details->'itinerary') d
    cross join lateral jsonb_array_elements(d->'activities') a;
  end if;
  if p_details ? 'budget' then
    delete from public.expenses where trip_id = p_trip_id;
    insert into public.expenses(trip_id, category, amount)
    select p_trip_id, b->>'category', (b->>'amount')::numeric from jsonb_array_elements(p_details->'budget') b;
  end if;
  if p_details ? 'checklist' then
    delete from public.checklist where trip_id = p_trip_id;
    insert into public.checklist(trip_id, item, status)
    select p_trip_id, c->>'item', (c->>'done')::boolean from jsonb_array_elements(p_details->'checklist') c;
  end if;
end $$;
revoke all on function public.replace_owned_trip_details(bigint,jsonb) from public, anon;
grant execute on function public.replace_owned_trip_details(bigint,jsonb) to authenticated;
commit;
