-- Changing the number of spots on a session (e.g. another court became free).
-- More spots: people on the waitlist move up straight away, in waitlist order, and are charged at that
-- moment (session price or their own rate), exactly as when someone cancels.
-- Fewer spots: allowed down to the number already booked. Nobody booked is ever removed.
-- Everything happens under the same session lock as booking and cancelling, so spots can't be double-filled.

-- ---------------------------------------------------------------------------
-- private.resize_session: shared by the two public functions below.
-- Returns how many people moved up off the waitlist, or -1 if the new number is below those already booked.
-- The caller must already have checked that the user is the coach.
-- ---------------------------------------------------------------------------
create function private.resize_session(p_session_id uuid, p_capacity integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_starts timestamptz;
  v_taken integer;
  v_promoted integer := 0;
  v_next_id uuid;
  v_next_member uuid;
begin
  select starts_at into v_starts from public.sessions where id = p_session_id for update;
  if not found then
    raise exception 'session_not_found';
  end if;

  select count(*) into v_taken from public.bookings
  where session_id = p_session_id and status in ('booked', 'attended', 'no_show', 'excused');
  if p_capacity < v_taken then
    return -1;
  end if;

  update public.sessions set capacity = p_capacity where id = p_session_id;

  while v_taken < p_capacity loop
    select id, member_id into v_next_id, v_next_member from public.bookings
    where session_id = p_session_id and status = 'waitlisted'
    order by waitlist_position
    limit 1
    for update;
    exit when v_next_id is null;

    update public.bookings set status = 'booked', waitlist_position = null where id = v_next_id;
    perform private.confirm_spot(v_next_id, v_next_member, v_starts);
    v_taken := v_taken + 1;
    v_promoted := v_promoted + 1;
    v_next_id := null;
  end loop;

  return v_promoted;
end;
$$;
revoke all on function private.resize_session(uuid, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- set_session_capacity: change one session's spots.
-- Returns {capacity, promoted}.
-- ---------------------------------------------------------------------------
create function public.set_session_capacity(p_session_id uuid, p_capacity integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_promoted integer;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;
  if p_capacity is null or p_capacity < 1 or p_capacity > 200 then
    raise exception 'capacity_out_of_range';
  end if;

  v_promoted := private.resize_session(p_session_id, p_capacity);
  if v_promoted < 0 then
    raise exception 'capacity_below_booked';
  end if;

  return jsonb_build_object('capacity', p_capacity, 'promoted', v_promoted);
end;
$$;

-- ---------------------------------------------------------------------------
-- set_series_capacity: change a weekly session's spots, and every upcoming session made from it.
-- An upcoming session that already has more people booked than the new number keeps its spots
-- (it is counted in 'skipped'). Returns {updated, skipped, promoted}.
-- ---------------------------------------------------------------------------
create function public.set_series_capacity(p_series_id uuid, p_capacity integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session uuid;
  v_result integer;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_promoted integer := 0;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;
  if p_capacity is null or p_capacity < 1 or p_capacity > 200 then
    raise exception 'capacity_out_of_range';
  end if;

  update public.session_series set capacity = p_capacity where id = p_series_id;
  if not found then
    raise exception 'series not found';
  end if;

  for v_session in
    select id from public.sessions where series_id = p_series_id and starts_at > now() order by starts_at
  loop
    v_result := private.resize_session(v_session, p_capacity);
    if v_result < 0 then
      v_skipped := v_skipped + 1;
    else
      v_updated := v_updated + 1;
      v_promoted := v_promoted + v_result;
    end if;
  end loop;

  return jsonb_build_object('updated', v_updated, 'skipped', v_skipped, 'promoted', v_promoted);
end;
$$;

revoke execute on function public.set_session_capacity(uuid, integer) from public, anon;
revoke execute on function public.set_series_capacity(uuid, integer) from public, anon;
grant execute on function public.set_session_capacity(uuid, integer) to authenticated;
grant execute on function public.set_series_capacity(uuid, integer) to authenticated;
