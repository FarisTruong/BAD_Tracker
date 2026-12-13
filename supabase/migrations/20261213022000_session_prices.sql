-- Session prices.
-- Normally each player pays their own rate (member_pricing.rate_cents). A session can instead have
-- one price for everyone (e.g. Friday night is $50 whoever you are). A weekly series can carry that
-- price, and every session created from it gets it. The coach can also change it on a single session.
-- null = each player's own rate. 0 = free for everyone.
-- As always, the price is copied into the charge when a spot is confirmed, so changing a session's
-- price later never changes charges already made. The 4-for-5 deal still makes a Saturday free.

alter table public.session_series
  add column price_cents integer check (price_cents is null or price_cents >= 0);
alter table public.sessions
  add column price_cents integer check (price_cents is null or price_cents >= 0);

comment on column public.sessions.price_cents is
  'One price for everyone on this session, in cents. Null = each player pays their own rate.';

-- ---------------------------------------------------------------------------
-- generate_sessions: unchanged, except new sessions take the series price.
-- ---------------------------------------------------------------------------
create or replace function public.generate_sessions(p_series_id uuid, p_from date, p_to date)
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

  insert into public.sessions (series_id, squad_id, starts_at, ends_at, capacity, location, price_cents)
  select s.id,
         s.squad_id,
         (d.day + s.start_time) at time zone 'Australia/Melbourne',
         (d.day + s.end_time) at time zone 'Australia/Melbourne',
         s.capacity,
         s.location,
         s.price_cents
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as g(ts)
  cross join lateral (select g.ts::date as day) as d
  where extract(isodow from d.day) = s.weekday
  on conflict (series_id, starts_at) do nothing;

  get diagnostics created = row_count;
  return created;
end;
$$;

-- ---------------------------------------------------------------------------
-- confirm_spot: unchanged, except a session price (if set) is charged instead of the member's rate.
-- ---------------------------------------------------------------------------
create or replace function private.confirm_spot(p_booking uuid, p_member uuid, p_starts timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rate integer;
  v_deal boolean;
  v_session_price integer;
  v_price integer;
  v_local timestamp := p_starts at time zone 'Australia/Melbourne';
  v_week date := date_trunc('week', p_starts at time zone 'Australia/Melbourne')::date;
  v_attended integer;
begin
  select s.price_cents into v_session_price
  from public.bookings b join public.sessions s on s.id = b.session_id
  where b.id = p_booking;

  select rate_cents, weekly_deal into v_rate, v_deal from public.member_pricing where member_id = p_member;
  if not found then
    raise exception 'no_rate';
  end if;
  v_price := coalesce(v_session_price, v_rate);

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

  if v_price > 0 then
    insert into public.ledger_entries (member_id, booking_id, type, amount_cents)
    values (p_member, p_booking, 'charge', v_price);
  end if;
  return v_price;
end;
$$;

revoke all on function private.confirm_spot(uuid, uuid, timestamptz) from public, anon, authenticated;
