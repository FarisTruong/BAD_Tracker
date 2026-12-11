-- Badminton Coach Tracker: initial schema.
-- Money is always integer cents. The ledger is the single source of truth for balances.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('member', 'coach');

create type public.booking_status as enum (
  'booked',
  'waitlisted',
  'cancelled',       -- cancelled more than 24h before: not charged (charge reversed)
  'late_cancelled',  -- cancelled within 24h: charged
  'attended',
  'no_show',         -- charged
  'excused'          -- no-show excused by the coach: charge waived
);

create type public.ledger_entry_type as enum ('charge', 'payment', 'credit', 'adjustment');

create type public.payment_method as enum ('cash', 'transfer');

-- ---------------------------------------------------------------------------
-- Profiles: one per auth user, holds the app role
-- ---------------------------------------------------------------------------
create table public.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       public.app_role not null default 'member',
  email      text,
  full_name  text,
  created_at timestamptz not null default now()
);

-- Every new sign-up gets a 'member' profile. Becoming coach is done by hand (see supabase/README.md).
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Members: a player. user_id is null for players who never log in;
-- the coach links it when they sign up later, so their history is kept.
-- ---------------------------------------------------------------------------
create table public.members (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid unique references auth.users (id) on delete set null,
  full_name  text not null check (length(trim(full_name)) > 0),
  phone      text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Per-member pricing. Rates are copied into each charge when a spot is confirmed,
-- so editing this row never changes past charges.
create table public.member_pricing (
  member_id        uuid primary key references public.members (id) on delete cascade,
  rate_cents       integer not null default 0 check (rate_cents >= 0),
  discount_cents   integer not null default 0 check (discount_cents >= 0),
  discount_percent integer not null default 0 check (discount_percent between 0 and 100),
  discount_reason  text,
  weekly_deal      boolean not null default false,
  updated_at       timestamptz not null default now(),
  -- a discount is either a fixed amount or a percentage, not both
  constraint one_discount_kind check (discount_cents = 0 or discount_percent = 0),
  constraint discount_has_reason check (
    (discount_cents = 0 and discount_percent = 0) or discount_reason is not null
  )
);

-- ---------------------------------------------------------------------------
-- Squads
-- ---------------------------------------------------------------------------
create table public.squads (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table public.squad_members (
  squad_id  uuid not null references public.squads (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  primary key (squad_id, member_id)
);
create index squad_members_member_id_idx on public.squad_members (member_id);

-- ---------------------------------------------------------------------------
-- Sessions
-- ---------------------------------------------------------------------------
-- A recurring weekly session. weekday is ISO: 1 = Monday ... 7 = Sunday.
create table public.session_series (
  id         uuid primary key default gen_random_uuid(),
  squad_id   uuid references public.squads (id) on delete set null,
  weekday    smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time   time not null,
  capacity   integer not null check (capacity > 0),
  location   text,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);

create table public.sessions (
  id         uuid primary key default gen_random_uuid(),
  series_id  uuid references public.session_series (id) on delete set null,
  squad_id   uuid references public.squads (id) on delete set null,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  capacity   integer not null check (capacity > 0),
  location   text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- generating sessions from a series twice must not create duplicates
  unique (series_id, starts_at)
);
create index sessions_starts_at_idx on public.sessions (starts_at);
create index sessions_squad_id_idx on public.sessions (squad_id);

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------
create table public.bookings (
  id                uuid primary key default gen_random_uuid(),
  session_id        uuid not null references public.sessions (id) on delete restrict,
  member_id         uuid not null references public.members (id) on delete restrict,
  status            public.booking_status not null,
  waitlist_position integer check (waitlist_position > 0),
  excuse_reason     text,
  cancelled_at      timestamptz,
  created_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  constraint waitlist_position_only_when_waitlisted
    check ((status = 'waitlisted') = (waitlist_position is not null)),
  constraint excused_needs_reason
    check (status <> 'excused' or length(trim(coalesce(excuse_reason, ''))) > 0),
  constraint cancelled_needs_time
    check (status not in ('cancelled', 'late_cancelled') or cancelled_at is not null)
);
-- A member holds at most one live booking per session (cancelled ones don't count).
create unique index bookings_one_live_per_member_idx
  on public.bookings (session_id, member_id)
  where status not in ('cancelled', 'late_cancelled');
create index bookings_member_id_idx on public.bookings (member_id);
create index bookings_session_status_idx on public.bookings (session_id, status);

-- ---------------------------------------------------------------------------
-- Ledger: the single source of truth for money.
-- Sign rule: charges positive; payments and credits negative;
-- adjustments are corrections (reversals are negative).
-- Entries are never updated or deleted: corrections are new adjustment entries.
-- ---------------------------------------------------------------------------
create table public.ledger_entries (
  id             uuid primary key default gen_random_uuid(),
  member_id      uuid not null references public.members (id) on delete restrict,
  booking_id     uuid references public.bookings (id) on delete restrict,
  type           public.ledger_entry_type not null,
  amount_cents   integer not null,
  payment_method public.payment_method,
  note           text,
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  constraint sign_matches_type check (
    case type
      when 'charge'     then amount_cents > 0
      when 'payment'    then amount_cents < 0
      when 'credit'     then amount_cents < 0
      when 'adjustment' then amount_cents <> 0
    end
  ),
  constraint payment_method_only_on_payments
    check ((type = 'payment') = (payment_method is not null))
);
create index ledger_entries_member_id_idx on public.ledger_entries (member_id, created_at);
create index ledger_entries_booking_id_idx on public.ledger_entries (booking_id);

create function public.ledger_entries_are_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'ledger entries cannot be changed or deleted; post an adjustment instead'
    using errcode = 'P0001';
end;
$$;

create trigger ledger_entries_no_update
  before update or delete on public.ledger_entries
  for each row execute function public.ledger_entries_are_immutable();

create trigger ledger_entries_no_truncate
  before truncate on public.ledger_entries
  for each statement execute function public.ledger_entries_are_immutable();

-- Records each week the 4-for-5 deal was applied, so it can never apply twice.
-- week_start is the Monday of the week.
create table public.weekly_deal_applied (
  member_id       uuid not null references public.members (id) on delete restrict,
  week_start      date not null check (extract(isodow from week_start) = 1),
  ledger_entry_id uuid references public.ledger_entries (id) on delete restrict,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  primary key (member_id, week_start)
);

-- ---------------------------------------------------------------------------
-- Balances: always derived from the ledger, never stored.
-- security_invoker makes the view obey the caller's RLS on ledger_entries.
-- ---------------------------------------------------------------------------
create view public.member_balances
with (security_invoker = true)
as
select m.id as member_id,
       m.full_name,
       m.active,
       coalesce(sum(l.amount_cents), 0)::bigint as balance_cents
from public.members m
left join public.ledger_entries l on l.member_id = m.id
group by m.id, m.full_name, m.active;
