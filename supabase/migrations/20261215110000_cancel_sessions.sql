-- Cancelling a session (e.g. no session one week, hall unavailable).
-- The session is kept and marked cancelled, so it stays in the history and "Create sessions" never
-- brings it back. Cancelling, in one locked step:
--   * refunds everything still charged for it (the club cancelled, so the 24-hour rule doesn't apply,
--     and late cancellations are refunded too), with adjustment entries; nothing is deleted
--   * takes everyone off it, waitlist included
--   * reverses any coaching pay for it
-- Nobody can be booked onto a cancelled session. Restoring it reopens it for bookings; people who were
-- on it are not put back automatically.

alter table public.sessions
  add column cancelled_at  timestamptz,
  add column cancel_reason text;

-- ---------------------------------------------------------------------------
-- No live bookings on a cancelled session, however they'd get there (booking, promotion, coach edits).
-- ---------------------------------------------------------------------------
create function private.no_bookings_on_cancelled_sessions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status not in ('cancelled', 'late_cancelled')
     and exists (select 1 from public.sessions where id = new.session_id and cancelled_at is not null) then
    raise exception 'session_cancelled';
  end if;
  return new;
end;
$$;
revoke all on function private.no_bookings_on_cancelled_sessions() from public, anon, authenticated;

create trigger bookings_not_on_cancelled_sessions
  before insert or update of status on public.bookings
  for each row execute function private.no_bookings_on_cancelled_sessions();

-- ---------------------------------------------------------------------------
-- cancel_session. Returns {refunded_people, refunded_cents, removed_people, coaches_reversed}.
-- ---------------------------------------------------------------------------
create function public.cancel_session(p_session_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cancelled timestamptz;
  v_starts timestamptz;
  v_note text;
  b record;
  c record;
  v_owed integer;
  v_refunded_people integer := 0;
  v_refunded_cents integer := 0;
  v_removed integer := 0;
  v_coaches integer := 0;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;

  select cancelled_at, starts_at into v_cancelled, v_starts from public.sessions where id = p_session_id for update;
  if not found then
    raise exception 'session_not_found';
  end if;
  if v_cancelled is not null then
    raise exception 'already_cancelled';
  end if;

  update public.sessions
  set cancelled_at = now(), cancel_reason = nullif(trim(p_reason), '')
  where id = p_session_id;

  v_note := 'Session cancelled by coach: '
    || to_char(v_starts at time zone 'Australia/Melbourne', 'Dy FMDD Mon')
    || coalesce(' (' || nullif(trim(p_reason), '') || ')', '');

  for b in
    select id, member_id, status from public.bookings where session_id = p_session_id for update
  loop
    select coalesce(sum(amount_cents), 0) into v_owed from public.ledger_entries where booking_id = b.id;
    if v_owed > 0 then
      insert into public.ledger_entries (member_id, booking_id, type, amount_cents, note)
      values (b.member_id, b.id, 'adjustment', -v_owed, v_note);
      v_refunded_people := v_refunded_people + 1;
      v_refunded_cents := v_refunded_cents + v_owed;
    end if;
    if b.status <> 'cancelled' then
      update public.bookings
      set status = 'cancelled', cancelled_at = coalesce(cancelled_at, now()), waitlist_position = null
      where id = b.id;
      if b.status <> 'late_cancelled' then
        v_removed := v_removed + 1;
      end if;
    end if;
  end loop;

  for c in
    delete from public.session_coaches where session_id = p_session_id returning member_id, pay_cents
  loop
    insert into public.ledger_entries (member_id, type, amount_cents, note)
    values (c.member_id, 'adjustment', c.pay_cents, 'Coaching reversed: ' || v_note);
    v_coaches := v_coaches + 1;
  end loop;

  return jsonb_build_object(
    'refunded_people', v_refunded_people,
    'refunded_cents', v_refunded_cents,
    'removed_people', v_removed,
    'coaches_reversed', v_coaches
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- restore_session: undo a cancellation by mistake. Reopens it for bookings; nobody is re-added.
-- ---------------------------------------------------------------------------
create function public.restore_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;
  update public.sessions set cancelled_at = null, cancel_reason = null
  where id = p_session_id and cancelled_at is not null;
  if not found then
    raise exception 'not_cancelled';
  end if;
end;
$$;

revoke execute on function public.cancel_session(uuid, text) from public, anon;
revoke execute on function public.restore_session(uuid) from public, anon;
grant execute on function public.cancel_session(uuid, text) to authenticated;
grant execute on function public.restore_session(uuid) to authenticated;
