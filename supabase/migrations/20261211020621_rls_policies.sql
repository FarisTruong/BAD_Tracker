-- Row Level Security.
-- Rule: a member can only read rows for the member record linked to their own user_id.
-- Only the coach can read everything and write members, attendance, payments, credits, adjustments.
-- Member self-service writes (booking, cancelling) will go through security-definer RPCs, not direct table access.

-- ---------------------------------------------------------------------------
-- Helpers. security definer so they can read profiles/members without recursing into RLS.
-- ---------------------------------------------------------------------------
create function public.is_coach()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where user_id = (select auth.uid()) and role = 'coach'
  );
$$;

-- The member record linked to the logged-in user, or null.
create function public.current_member_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.members where user_id = (select auth.uid());
$$;

revoke execute on function public.is_coach() from public, anon;
revoke execute on function public.current_member_id() from public, anon;
grant execute on function public.is_coach() to authenticated;
grant execute on function public.current_member_id() to authenticated;

-- Trigger helper must never be callable as an RPC.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Lock down privileges RLS does not cover. Supabase grants ALL on public tables to
-- anon/authenticated by default, and TRUNCATE ignores RLS entirely.
-- ---------------------------------------------------------------------------
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;

-- Nothing here is public: anonymous visitors get no table access at all.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- ---------------------------------------------------------------------------
-- Enable RLS on every table
-- ---------------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.members             enable row level security;
alter table public.member_pricing      enable row level security;
alter table public.squads              enable row level security;
alter table public.squad_members       enable row level security;
alter table public.session_series      enable row level security;
alter table public.sessions            enable row level security;
alter table public.bookings            enable row level security;
alter table public.ledger_entries      enable row level security;
alter table public.weekly_deal_applied enable row level security;

-- ---------------------------------------------------------------------------
-- profiles: read your own; only the coach can read all or change roles.
-- Members have no update policy, so they cannot promote themselves.
-- ---------------------------------------------------------------------------
create policy "profiles: read own or coach" on public.profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_coach()));

create policy "profiles: coach updates" on public.profiles
  for update to authenticated
  using ((select public.is_coach()))
  with check ((select public.is_coach()));

-- ---------------------------------------------------------------------------
-- members
-- ---------------------------------------------------------------------------
create policy "members: read own or coach" on public.members
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_coach()));

create policy "members: coach inserts" on public.members
  for insert to authenticated with check ((select public.is_coach()));

create policy "members: coach updates" on public.members
  for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

create policy "members: coach deletes" on public.members
  for delete to authenticated using ((select public.is_coach()));

-- ---------------------------------------------------------------------------
-- member_pricing
-- ---------------------------------------------------------------------------
create policy "member_pricing: read own or coach" on public.member_pricing
  for select to authenticated
  using (member_id = (select public.current_member_id()) or (select public.is_coach()));

create policy "member_pricing: coach writes" on public.member_pricing
  for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- ---------------------------------------------------------------------------
-- squads: names are not private, any logged-in user can read them.
-- squad_members: who is in which squad is limited to yourself (coach sees all).
-- ---------------------------------------------------------------------------
create policy "squads: logged-in users read" on public.squads
  for select to authenticated using (true);

create policy "squads: coach writes" on public.squads
  for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

create policy "squad_members: read own or coach" on public.squad_members
  for select to authenticated
  using (member_id = (select public.current_member_id()) or (select public.is_coach()));

create policy "squad_members: coach writes" on public.squad_members
  for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- ---------------------------------------------------------------------------
-- session_series and sessions: the schedule is readable by logged-in users so they can book.
-- ---------------------------------------------------------------------------
create policy "session_series: logged-in users read" on public.session_series
  for select to authenticated using (true);

create policy "session_series: coach writes" on public.session_series
  for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

create policy "sessions: logged-in users read" on public.sessions
  for select to authenticated using (true);

create policy "sessions: coach writes" on public.sessions
  for all to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- ---------------------------------------------------------------------------
-- bookings: read own; all writes by the coach (member booking/cancel goes via RPC later).
-- ---------------------------------------------------------------------------
create policy "bookings: read own or coach" on public.bookings
  for select to authenticated
  using (member_id = (select public.current_member_id()) or (select public.is_coach()));

create policy "bookings: coach inserts" on public.bookings
  for insert to authenticated with check ((select public.is_coach()));

create policy "bookings: coach updates" on public.bookings
  for update to authenticated
  using ((select public.is_coach())) with check ((select public.is_coach()));

-- ---------------------------------------------------------------------------
-- ledger_entries: read own; coach inserts. No update/delete policies, and a trigger
-- blocks updates and deletes for everyone.
-- ---------------------------------------------------------------------------
create policy "ledger_entries: read own or coach" on public.ledger_entries
  for select to authenticated
  using (member_id = (select public.current_member_id()) or (select public.is_coach()));

create policy "ledger_entries: coach inserts" on public.ledger_entries
  for insert to authenticated
  with check ((select public.is_coach()) and created_by = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- weekly_deal_applied
-- ---------------------------------------------------------------------------
create policy "weekly_deal_applied: read own or coach" on public.weekly_deal_applied
  for select to authenticated
  using (member_id = (select public.current_member_id()) or (select public.is_coach()));

create policy "weekly_deal_applied: coach inserts" on public.weekly_deal_applied
  for insert to authenticated with check ((select public.is_coach()));

-- The balances view follows ledger/members RLS (security_invoker) but needs a grant.
revoke all on public.member_balances from anon;
grant select on public.member_balances to authenticated;
