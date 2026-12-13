-- Coaching pay.
-- Some trainees coach sessions. Each coach has a default hourly rate; when the coach is added to a
-- session the rate can be changed for that session. Pay is always the full session length x the
-- hourly rate, rounded to the cent, and goes into the ledger as a credit straight away, so it is
-- already off their balance when everyone pays at the end of the week.
-- Removing a coach from a session reverses the credit with an adjustment (ledger entries are never
-- edited or deleted). A person cannot coach and play in the same session.

alter table public.member_pricing
  add column coaching_rate_cents integer check (coaching_rate_cents is null or coaching_rate_cents > 0);

comment on column public.member_pricing.coaching_rate_cents is
  'Default hourly coaching rate in cents. Null if they do not coach.';

create table public.session_coaches (
  session_id        uuid not null references public.sessions (id) on delete restrict,
  member_id         uuid not null references public.members (id) on delete restrict,
  minutes           integer not null check (minutes > 0),
  hourly_rate_cents integer not null check (hourly_rate_cents > 0),
  pay_cents         integer not null check (pay_cents > 0),
  credit_entry_id   uuid not null references public.ledger_entries (id) on delete restrict,
  created_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  primary key (session_id, member_id)
);
create index session_coaches_member_id_idx on public.session_coaches (member_id);

alter table public.session_coaches enable row level security;

create policy "session_coaches: read own or coach" on public.session_coaches
  for select to authenticated
  using (member_id = (select public.current_member_id()) or (select public.is_coach()));

create policy "session_coaches: coach inserts" on public.session_coaches
  for insert to authenticated with check ((select public.is_coach()));

create policy "session_coaches: coach deletes" on public.session_coaches
  for delete to authenticated using ((select public.is_coach()));

revoke all on public.session_coaches from anon;
revoke truncate, references, trigger on public.session_coaches from authenticated;

-- ---------------------------------------------------------------------------
-- Coaches and players are kept apart, whichever way round it happens.
-- ---------------------------------------------------------------------------
create function private.coach_cannot_play()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status not in ('cancelled', 'late_cancelled')
     and exists (select 1 from public.session_coaches where session_id = new.session_id and member_id = new.member_id) then
    raise exception 'coach_is_coaching';
  end if;
  return new;
end;
$$;
revoke all on function private.coach_cannot_play() from public, anon, authenticated;

create trigger bookings_coach_cannot_play
  before insert or update of status on public.bookings
  for each row execute function private.coach_cannot_play();

-- ---------------------------------------------------------------------------
-- add_session_coach: make someone a coach of a session and credit their pay.
-- p_hourly_rate_cents null = use their default coaching rate.
-- Returns the pay in cents.
-- ---------------------------------------------------------------------------
create function public.add_session_coach(p_session_id uuid, p_member_id uuid, p_hourly_rate_cents integer default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_starts timestamptz;
  v_ends timestamptz;
  v_squad text;
  v_rate integer;
  v_minutes integer;
  v_pay integer;
  v_entry uuid;
  v_hours text;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;

  select s.starts_at, s.ends_at into v_starts, v_ends from public.sessions s where s.id = p_session_id for update;
  if not found then
    raise exception 'session not found';
  end if;
  select q.name into v_squad from public.sessions s join public.squads q on q.id = s.squad_id where s.id = p_session_id;

  if exists (select 1 from public.session_coaches where session_id = p_session_id and member_id = p_member_id) then
    raise exception 'already_coaching';
  end if;
  if exists (select 1 from public.bookings
             where session_id = p_session_id and member_id = p_member_id
               and status not in ('cancelled', 'late_cancelled')) then
    raise exception 'coach_is_playing';
  end if;

  v_rate := p_hourly_rate_cents;
  if v_rate is null then
    select coaching_rate_cents into v_rate from public.member_pricing where member_id = p_member_id;
  end if;
  if v_rate is null or v_rate <= 0 then
    raise exception 'no_coaching_rate';
  end if;

  v_minutes := round(extract(epoch from (v_ends - v_starts)) / 60)::integer;
  v_pay := round(v_rate::numeric * v_minutes / 60)::integer;
  v_hours := trim(trailing '.' from trim(trailing '0' from to_char(v_minutes / 60.0, 'FM9990.00')));

  insert into public.ledger_entries (member_id, type, amount_cents, note)
  values (
    p_member_id,
    'credit',
    -v_pay,
    'Coaching: ' || coalesce(v_squad || ', ', '')
      || to_char(v_starts at time zone 'Australia/Melbourne', 'Dy FMDD Mon')
      || ', ' || v_hours || ' h @ $' || to_char(v_rate / 100.0, 'FM9999990.00') || '/h'
  )
  returning id into v_entry;

  insert into public.session_coaches (session_id, member_id, minutes, hourly_rate_cents, pay_cents, credit_entry_id)
  values (p_session_id, p_member_id, v_minutes, v_rate, v_pay, v_entry);

  return v_pay;
end;
$$;

-- ---------------------------------------------------------------------------
-- remove_session_coach: take someone off a session's coaches and reverse their pay.
-- Returns the amount reversed in cents.
-- ---------------------------------------------------------------------------
create function public.remove_session_coach(p_session_id uuid, p_member_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_pay integer;
  v_starts timestamptz;
begin
  if not public.is_coach() then
    raise exception 'only the coach can do this' using errcode = '42501';
  end if;

  select starts_at into v_starts from public.sessions where id = p_session_id for update;

  delete from public.session_coaches
  where session_id = p_session_id and member_id = p_member_id
  returning pay_cents into v_pay;
  if not found then
    raise exception 'not_coaching';
  end if;

  insert into public.ledger_entries (member_id, type, amount_cents, note)
  values (
    p_member_id,
    'adjustment',
    v_pay,
    'Coaching removed: ' || to_char(v_starts at time zone 'Australia/Melbourne', 'Dy FMDD Mon')
  );

  return v_pay;
end;
$$;

revoke execute on function public.add_session_coach(uuid, uuid, integer) from public, anon;
revoke execute on function public.remove_session_coach(uuid, uuid) from public, anon;
grant execute on function public.add_session_coach(uuid, uuid, integer) to authenticated;
grant execute on function public.remove_session_coach(uuid, uuid) to authenticated;
