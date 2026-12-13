-- Spots taken and waitlist length per session, for the member booking screen.
-- Members can't read other people's bookings (RLS), so this returns counts only: no names, no member ids.
create function public.session_spots(p_from timestamptz, p_to timestamptz)
returns table (session_id uuid, taken integer, waiting integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         (count(b.id) filter (where b.status in ('booked', 'attended', 'no_show', 'excused')))::integer,
         (count(b.id) filter (where b.status = 'waitlisted'))::integer
  from public.sessions s
  left join public.bookings b on b.session_id = s.id
  where s.starts_at >= p_from
    and s.starts_at < p_to
    and p_to - p_from <= interval '62 days'
  group by s.id;
$$;

revoke execute on function public.session_spots(timestamptz, timestamptz) from public, anon;
grant execute on function public.session_spots(timestamptz, timestamptz) to authenticated;
