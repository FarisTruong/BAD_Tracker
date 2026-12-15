import { attempt } from '#lib/server/actions.js';
import { requiredText } from '#lib/server/forms.js';
import { bookMySpot } from '#lib/server/member.js';
import { formatCents } from '#lib/billing/money.js';
import type { Actions, PageServerLoad } from './$types';

const DAY = 24 * 60 * 60 * 1000;

export const load: PageServerLoad = async ({ parent, locals: { supabase } }) => {
	const { member } = await parent();
	if (!member) return { sessions: [] };

	const from = new Date();
	const to = new Date(from.getTime() + 21 * DAY);
	const [sessions, spots, mine] = await Promise.all([
		supabase
			.from('sessions')
			.select('id, starts_at, ends_at, capacity, location, price_cents, squads(name)')
			.is('deleted_at', null)
			.is('cancelled_at', null)
			.gte('starts_at', from.toISOString())
			.lt('starts_at', to.toISOString())
			.order('starts_at'),
		supabase.rpc('session_spots', { p_from: from.toISOString(), p_to: to.toISOString() }),
		supabase
			.from('bookings')
			.select('session_id, status, waitlist_position')
			.eq('member_id', member.id)
			.in('status', ['booked', 'waitlisted', 'attended', 'no_show', 'excused'])
	]);

	const spotsOf = new Map((spots.data ?? []).map((s) => [s.session_id, s]));
	const mineOf = new Map((mine.data ?? []).map((b) => [b.session_id, b]));
	return {
		sessions: (sessions.data ?? []).map((s) => ({
			id: s.id,
			starts_at: s.starts_at,
			ends_at: s.ends_at,
			where: [s.squads?.name, s.location].filter(Boolean).join(' · '),
			price_cents: s.price_cents,
			spotsLeft: Math.max(0, s.capacity - (spotsOf.get(s.id)?.taken ?? 0)),
			waiting: spotsOf.get(s.id)?.waiting ?? 0,
			mine: mineOf.get(s.id) ?? null
		}))
	};
};

export const actions: Actions = {
	book: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const r = await bookMySpot(supabase, requiredText(await request.formData(), 'session_id'));
			if (r.status === 'waitlisted') {
				return { ok: `The session is full, so you're number ${r.waitlist_position} on the waitlist. You won't pay unless you get a spot.` };
			}
			return { ok: r.charged_cents ? `Booked. ${formatCents(r.charged_cents)} added to your balance.` : 'Booked.' };
		})
};
