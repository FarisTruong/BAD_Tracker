-- Deleting cancelled sessions and weekly sessions, so they don't clutter the app.
--
-- A cancelled session that anyone was ever booked on still has money records (the charge and its
-- refund) pointing at it, and money records are never deleted. So "deleting" it hides it everywhere
-- in the app (deleted_at) and keeps the row for those records. Balances are unaffected (the refund
-- already cancelled the charge out), and "Create sessions" never brings it back.
--
-- Deleting a weekly session removes it and every one of its sessions nobody was ever booked on.
-- Sessions with booking history (past, or cancelled) stay, just no longer linked to a weekly session.
-- It is refused while any of its upcoming sessions still has people on it: cancel those first.

alter table public.sessions add column deleted_at timestamptz;

-- ---------------------------------------------------------------------------
-- delete_session: only for cancelled sessions.
-- ---------------------------------------------------------------------------
create function public.delete_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cancelled timestamptz;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;

  select cancelled_at into v_cancelled from public.sessions where id = p_session_id for update;
  if not found then
    raise exception 'session_not_found';
  end if;
  if v_cancelled is null then
    raise exception 'cancel_first';
  end if;

  update public.sessions set deleted_at = coalesce(deleted_at, now()) where id = p_session_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- delete_series. Returns {sessions_removed, sessions_kept}.
-- ---------------------------------------------------------------------------
create function public.delete_series(p_series_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed integer;
  v_kept integer;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;

  perform 1 from public.session_series where id = p_series_id for update;
  if not found then
    raise exception 'series not found';
  end if;

  if exists (
    select 1 from public.sessions s
    join public.bookings b on b.session_id = s.id
    where s.series_id = p_series_id
      and s.starts_at > now()
      and s.cancelled_at is null
      and b.status in ('booked', 'waitlisted')
  ) then
    raise exception 'series_has_bookings';
  end if;

  delete from public.sessions s
  where s.series_id = p_series_id
    and not exists (select 1 from public.bookings b where b.session_id = s.id)
    and not exists (select 1 from public.session_coaches c where c.session_id = s.id);
  get diagnostics v_removed = row_count;

  select count(*) into v_kept from public.sessions where series_id = p_series_id;

  delete from public.session_series where id = p_series_id; -- kept sessions' series_id becomes null

  return jsonb_build_object('sessions_removed', v_removed, 'sessions_kept', v_kept);
end;
$$;

revoke execute on function public.delete_session(uuid) from public, anon;
revoke execute on function public.delete_series(uuid) from public, anon;
grant execute on function public.delete_session(uuid) to authenticated;
grant execute on function public.delete_series(uuid) to authenticated;
