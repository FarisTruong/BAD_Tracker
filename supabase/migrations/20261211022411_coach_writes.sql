-- Database functions the coach screens use, so multi-step money changes happen all-or-nothing.
-- Both run as the caller (security invoker): RLS still applies, and they refuse anyone but the coach.

-- A booking can only ever be charged once.
create unique index ledger_entries_one_charge_per_booking
  on public.ledger_entries (booking_id)
  where type = 'charge';

-- ---------------------------------------------------------------------------
-- Create the individual sessions of a weekly series for a date range.
-- Times are the club's local time (Australia/Melbourne, matching CLUB_TIME_ZONE in the app),
-- so a 6pm session stays at 6pm across daylight-saving changes. Safe to run twice.
-- ---------------------------------------------------------------------------
create function public.generate_sessions(p_series_id uuid, p_from date, p_to date)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.session_series;
  created integer;
begin
  if not public.is_coach() then
    raise exception 'only the coach can create sessions' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'pick a date range of up to a year';
  end if;

  select * into s from public.session_series where id = p_series_id;
  if not found then
    raise exception 'series not found';
  end if;

  insert into public.sessions (series_id, squad_id, starts_at, ends_at, capacity, location)
  select s.id,
         s.squad_id,
         (d.day + s.start_time) at time zone 'Australia/Melbourne',
         (d.day + s.end_time) at time zone 'Australia/Melbourne',
         s.capacity,
         s.location
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as g(ts)
  cross join lateral (select g.ts::date as day) as d
  where extract(isodow from d.day) = s.weekday
  on conflict (series_id, starts_at) do nothing;

  get diagnostics created = row_count;
  return created;
end;
$$;

-- ---------------------------------------------------------------------------
-- Apply one coach action in a single transaction. The app works out what to post (pure TypeScript
-- in src/lib/billing); this function applies it all or nothing.
--
-- p = {
--   new_bookings:    [{id, session_id, member_id, status: 'booked' | 'waitlisted'}],
--   booking_updates: [{id, from_status, status, excuse_reason, cancelled_at}],
--   ledger:          [{member_id, booking_id, type, amount_cents, payment_method, note}],
--   deal_weeks:      [{member_id, week_start}]
-- }
--
-- Raises 'session_full' if a booking would go over capacity (the session row is locked while counting),
-- and 'booking_changed' if a booking is no longer in from_status (someone else changed it first).
-- ---------------------------------------------------------------------------
create function public.coach_post(p jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  nb record;
  bu record;
  v_session uuid;
  v_capacity integer;
  v_taken integer;
  v_position integer;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;

  for nb in
    select * from jsonb_to_recordset(coalesce(p -> 'new_bookings', '[]'::jsonb))
      as x(id uuid, session_id uuid, member_id uuid, status public.booking_status)
  loop
    if nb.status not in ('booked', 'waitlisted') then
      raise exception 'a new booking must be booked or waitlisted';
    end if;

    select capacity into v_capacity from public.sessions where id = nb.session_id for update;
    if not found then
      raise exception 'session not found';
    end if;

    v_position := null;
    if nb.status = 'booked' then
      select count(*) into v_taken from public.bookings
      where session_id = nb.session_id and status in ('booked', 'attended', 'no_show', 'excused');
      if v_taken >= v_capacity then
        raise exception 'session_full';
      end if;
    else
      select coalesce(max(waitlist_position), 0) + 1 into v_position from public.bookings
      where session_id = nb.session_id and status = 'waitlisted';
    end if;

    insert into public.bookings (id, session_id, member_id, status, waitlist_position)
    values (nb.id, nb.session_id, nb.member_id, nb.status, v_position);
  end loop;

  for bu in
    select * from jsonb_to_recordset(coalesce(p -> 'booking_updates', '[]'::jsonb))
      as x(id uuid, from_status public.booking_status, status public.booking_status,
           excuse_reason text, cancelled_at timestamptz)
  loop
    -- Promotion off the waitlist takes a spot: check capacity under the same lock.
    if bu.from_status = 'waitlisted' and bu.status = 'booked' then
      select b.session_id into v_session from public.bookings b where b.id = bu.id;
      select capacity into v_capacity from public.sessions where id = v_session for update;
      select count(*) into v_taken from public.bookings
      where session_id = v_session and status in ('booked', 'attended', 'no_show', 'excused');
      if v_taken >= v_capacity then
        raise exception 'session_full';
      end if;
    end if;

    update public.bookings
    set status = bu.status,
        excuse_reason = bu.excuse_reason,
        cancelled_at = bu.cancelled_at,
        waitlist_position = case when bu.status = 'waitlisted' then waitlist_position end
    where id = bu.id and status = bu.from_status;
    if not found then
      raise exception 'booking_changed';
    end if;
  end loop;

  insert into public.ledger_entries (member_id, booking_id, type, amount_cents, payment_method, note)
  select member_id, booking_id, type, amount_cents, payment_method, note
  from jsonb_to_recordset(coalesce(p -> 'ledger', '[]'::jsonb))
    as x(member_id uuid, booking_id uuid, type public.ledger_entry_type, amount_cents integer,
         payment_method public.payment_method, note text);

  -- The primary key makes a second application of the deal for the same week fail (and roll everything back).
  insert into public.weekly_deal_applied (member_id, week_start)
  select member_id, week_start
  from jsonb_to_recordset(coalesce(p -> 'deal_weeks', '[]'::jsonb)) as x(member_id uuid, week_start date);
end;
$$;

revoke execute on function public.generate_sessions(uuid, date, date) from public, anon;
revoke execute on function public.coach_post(jsonb) from public, anon;
grant execute on function public.generate_sessions(uuid, date, date) to authenticated;
grant execute on function public.coach_post(jsonb) to authenticated;
