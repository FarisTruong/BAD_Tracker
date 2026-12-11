-- Booking and cancelling, for members (their own bookings) and the coach (anyone's).
-- Each runs in one transaction that locks the session row, so two people can never both take
-- the last spot, and a freed spot goes to exactly one person on the waitlist.
--
-- The money rules mirror src/lib/billing (tested there): a confirmed spot is charged at the member's
-- current rate; a Saturday is free if the 4-for-5 deal was earned that week; cancelling more than 24h
-- ahead reverses what is owed for the booking; within 24h the charge stays; the waitlist is free.

-- Internal helpers live outside the API schema so they can't be called directly over HTTP.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Charge a just-confirmed spot (booking or promotion). Returns the amount charged.
create function private.confirm_spot(p_booking uuid, p_member uuid, p_starts timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rate integer;
  v_deal boolean;
  v_local timestamp := p_starts at time zone 'Australia/Melbourne';
  v_week date := date_trunc('week', p_starts at time zone 'Australia/Melbourne')::date;
  v_attended integer;
begin
  select rate_cents, weekly_deal into v_rate, v_deal from public.member_pricing where member_id = p_member;
  if not found then
    raise exception 'no_rate';
  end if;

  -- 4-for-5: a Saturday in a week where all 4 weekday sessions were attended is free (once per week).
  if v_deal and extract(isodow from v_local) = 6
     and not exists (select 1 from public.weekly_deal_applied where member_id = p_member and week_start = v_week) then
    select count(distinct b.id) into v_attended
    from public.bookings b
    join public.sessions s on s.id = b.session_id
    where b.member_id = p_member
      and b.status = 'attended'
      and date_trunc('week', s.starts_at at time zone 'Australia/Melbourne')::date = v_week
      and extract(isodow from s.starts_at at time zone 'Australia/Melbourne') <= 5;
    if v_attended >= 4 then
      insert into public.weekly_deal_applied (member_id, week_start) values (p_member, v_week);
      return 0;
    end if;
  end if;

  if v_rate > 0 then
    insert into public.ledger_entries (member_id, booking_id, type, amount_cents)
    values (p_member, p_booking, 'charge', v_rate);
  end if;
  return v_rate;
end;
$$;

revoke all on function private.confirm_spot(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- book_session: book a spot, or join the waitlist if full.
-- Members call it with just the session (books themselves); the coach passes p_member_id.
-- Returns {booking_id, status: 'booked' | 'waitlisted', waitlist_position, charged_cents}.
-- ---------------------------------------------------------------------------
create function public.book_session(p_session_id uuid, p_member_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_coach boolean := public.is_coach();
  v_member uuid;
  v_active boolean;
  v_starts timestamptz;
  v_capacity integer;
  v_taken integer;
  v_status public.booking_status;
  v_position integer;
  v_booking uuid := gen_random_uuid();
  v_charged integer := 0;
begin
  if v_uid is null then
    raise exception 'not_logged_in' using errcode = '42501';
  end if;

  select id into v_member from public.members where user_id = v_uid;
  if p_member_id is not null and p_member_id is distinct from v_member then
    if not v_coach then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    v_member := p_member_id;
  end if;
  if v_member is null then
    raise exception 'no_member_record';
  end if;

  select active into v_active from public.members where id = v_member;
  if not found then
    raise exception 'member_not_found';
  end if;
  if not v_active and not v_coach then
    raise exception 'member_inactive';
  end if;
  if not exists (select 1 from public.member_pricing where member_id = v_member) then
    raise exception 'no_rate';
  end if;

  -- Lock the session: everyone booking it queues here, so the count below can't go stale.
  select starts_at, capacity into v_starts, v_capacity from public.sessions where id = p_session_id for update;
  if not found then
    raise exception 'session_not_found';
  end if;
  if v_starts <= now() and not v_coach then
    raise exception 'session_started';
  end if;

  if exists (
    select 1 from public.bookings
    where session_id = p_session_id and member_id = v_member and status not in ('cancelled', 'late_cancelled')
  ) then
    raise exception 'already_booked';
  end if;

  select count(*) into v_taken from public.bookings
  where session_id = p_session_id and status in ('booked', 'attended', 'no_show', 'excused');

  if v_taken < v_capacity then
    v_status := 'booked';
  else
    v_status := 'waitlisted';
    select coalesce(max(waitlist_position), 0) + 1 into v_position
    from public.bookings where session_id = p_session_id and status = 'waitlisted';
  end if;

  insert into public.bookings (id, session_id, member_id, status, waitlist_position)
  values (v_booking, p_session_id, v_member, v_status, v_position);

  if v_status = 'booked' then
    v_charged := private.confirm_spot(v_booking, v_member, v_starts);
  end if;

  return jsonb_build_object(
    'booking_id', v_booking,
    'status', v_status,
    'waitlist_position', v_position,
    'charged_cents', v_charged
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- cancel_booking: cancel a booking or leave the waitlist.
-- More than 24h before: 'cancelled' and what's owed for it is reversed. Within 24h: 'late_cancelled',
-- charge stays. Leaving the waitlist is always free. If a booked spot frees up before the session
-- starts, the first person on the waitlist is promoted and charged at their current rate.
-- Returns {status, refunded_cents, promoted_booking_id, promoted_member_id}.
-- ---------------------------------------------------------------------------
create function public.cancel_booking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_coach boolean := public.is_coach();
  v_session uuid;
  v_member uuid;
  v_old public.booking_status;
  v_new public.booking_status;
  v_starts timestamptz;
  v_owed integer;
  v_refunded integer := 0;
  v_next_id uuid;
  v_next_member uuid;
begin
  if v_uid is null then
    raise exception 'not_logged_in' using errcode = '42501';
  end if;

  select session_id, member_id into v_session, v_member from public.bookings where id = p_booking_id;
  if not found then
    raise exception 'booking_not_found';
  end if;
  if not v_coach and not exists (select 1 from public.members where id = v_member and user_id = v_uid) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- Same lock as booking, then re-read the booking under it.
  select starts_at into v_starts from public.sessions where id = v_session for update;
  select status into v_old from public.bookings where id = p_booking_id for update;

  if v_old not in ('booked', 'waitlisted') then
    raise exception 'cannot_cancel';
  end if;
  if v_starts <= now() and not v_coach then
    raise exception 'session_started';
  end if;

  if v_old = 'waitlisted' or v_starts - now() > interval '24 hours' then
    v_new := 'cancelled';
  else
    v_new := 'late_cancelled';
  end if;

  update public.bookings
  set status = v_new, cancelled_at = now(), waitlist_position = null
  where id = p_booking_id;

  if v_new = 'cancelled' then
    select coalesce(sum(amount_cents), 0) into v_owed from public.ledger_entries where booking_id = p_booking_id;
    if v_owed > 0 then
      insert into public.ledger_entries (member_id, booking_id, type, amount_cents, note)
      values (v_member, p_booking_id, 'adjustment', -v_owed, 'Cancelled more than 24 hours before the session');
      v_refunded := v_owed;
    end if;
  end if;

  if v_old = 'booked' and v_starts > now() then
    select id, member_id into v_next_id, v_next_member from public.bookings
    where session_id = v_session and status = 'waitlisted'
    order by waitlist_position
    limit 1
    for update;
    if v_next_id is not null then
      update public.bookings set status = 'booked', waitlist_position = null where id = v_next_id;
      perform private.confirm_spot(v_next_id, v_next_member, v_starts);
    end if;
  end if;

  return jsonb_build_object(
    'status', v_new,
    'refunded_cents', v_refunded,
    'promoted_booking_id', v_next_id,
    'promoted_member_id', v_next_member
  );
end;
$$;

revoke execute on function public.book_session(uuid, uuid) from public, anon;
revoke execute on function public.cancel_booking(uuid) from public, anon;
grant execute on function public.book_session(uuid, uuid) to authenticated;
grant execute on function public.cancel_booking(uuid) to authenticated;
