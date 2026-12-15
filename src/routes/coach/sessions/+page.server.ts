import type { PageServerLoad } from './$types';

const DAY = 24 * 60 * 60 * 1000;

export const load: PageServerLoad = async ({ url, locals: { supabase } }) => {
	const past = url.searchParams.get('show') === 'past';
	const now = Date.now();
	const from = new Date(past ? now - 28 * DAY : now - 2 * DAY).toISOString();
	const to = new Date(past ? now : now + 21 * DAY).toISOString();

	const sessions = await supabase
		.from('sessions')
		.select('id, starts_at, ends_at, capacity, location, price_cents, cancelled_at, squads(name), bookings(status)')
		.is('deleted_at', null)
		.gte('starts_at', from)
		.lt('starts_at', to)
		.order('starts_at', { ascending: !past });

	return {
		past,
		sessions: (sessions.data ?? []).map((s) => {
			const count = (statuses: string[]) => s.bookings.filter((b) => statuses.includes(b.status)).length;
			return {
				id: s.id,
				starts_at: s.starts_at,
				ends_at: s.ends_at,
				capacity: s.capacity,
				location: s.location,
				price_cents: s.price_cents,
				cancelled: s.cancelled_at !== null,
				squad: s.squads?.name ?? null,
				taken: count(['booked', 'attended', 'no_show', 'excused']),
				waitlist: count(['waitlisted']),
				toMark: new Date(s.starts_at).getTime() < now ? count(['booked']) : 0
			};
		})
	};
};
