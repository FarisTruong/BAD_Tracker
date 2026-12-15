import { CLUB_TIME_ZONE, localDate } from '#lib/billing/index.js';
import type { PageServerLoad } from './$types';

const DAY = 24 * 60 * 60 * 1000;

export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const now = Date.now();
	const [balances, recent] = await Promise.all([
		supabase.from('member_balances').select('member_id, full_name, balance_cents').gt('balance_cents', 0).order('balance_cents', { ascending: false }),
		supabase
			.from('sessions')
			.select('id, starts_at, squads(name), bookings(status)')
			.is('deleted_at', null)
			.is('cancelled_at', null)
			.gte('starts_at', new Date(now - 7 * DAY).toISOString())
			.lt('starts_at', new Date(now + DAY).toISOString())
			.order('starts_at')
	]);

	const owing = (balances.data ?? []).map((b) => ({ id: b.member_id!, name: b.full_name ?? '', cents: b.balance_cents ?? 0 }));
	const today = localDate(new Date(now), CLUB_TIME_ZONE);
	const sessions = (recent.data ?? []).map((s) => ({
		id: s.id,
		starts_at: s.starts_at,
		squad: s.squads?.name ?? null,
		booked: s.bookings.filter((b) => ['booked', 'attended', 'no_show', 'excused'].includes(b.status)).length,
		toMark: new Date(s.starts_at).getTime() < now ? s.bookings.filter((b) => b.status === 'booked').length : 0
	}));

	return {
		owing,
		totalOwed: owing.reduce((sum, o) => sum + o.cents, 0),
		today: sessions.filter((s) => localDate(new Date(s.starts_at), CLUB_TIME_ZONE) === today),
		unmarked: sessions.filter((s) => s.toMark > 0 && localDate(new Date(s.starts_at), CLUB_TIME_ZONE) !== today)
	};
};
