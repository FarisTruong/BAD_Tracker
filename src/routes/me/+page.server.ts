import { attempt } from '#lib/server/actions.js';
import { requiredText } from '#lib/server/forms.js';
import { cancelMyBooking } from '#lib/server/member.js';
import { formatCents } from '#lib/billing/money.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals: { supabase } }) => {
	const { member } = await parent();
	if (!member) return { upcoming: [], history: [], balance_cents: 0 };

	const [bookings, ledger] = await Promise.all([
		supabase
			.from('bookings')
			.select('id, status, waitlist_position, sessions!inner(starts_at, ends_at, location, squads(name))')
			.eq('member_id', member.id)
			.in('status', ['booked', 'waitlisted'])
			.gte('sessions.starts_at', new Date().toISOString()),
		supabase
			.from('ledger_entries')
			.select('id, type, amount_cents, payment_method, note, created_at, bookings(sessions(starts_at))')
			.eq('member_id', member.id)
			.order('created_at')
	]);

	let running = 0;
	const history = (ledger.data ?? [])
		.map((e) => {
			running += e.amount_cents;
			return { ...e, session_starts_at: e.bookings?.sessions?.starts_at ?? null, balance_after: running };
		})
		.reverse();

	return {
		balance_cents: running,
		history,
		upcoming: (bookings.data ?? [])
			.map((b) => ({
				id: b.id,
				status: b.status,
				waitlist_position: b.waitlist_position,
				starts_at: b.sessions.starts_at,
				ends_at: b.sessions.ends_at,
				where: [b.sessions.squads?.name, b.sessions.location].filter(Boolean).join(' · ')
			}))
			.sort((a, b) => a.starts_at.localeCompare(b.starts_at))
	};
};

export const actions: Actions = {
	cancel: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const result = await cancelMyBooking(supabase, requiredText(await request.formData(), 'booking_id'));
			if (result.status === 'late_cancelled') return { ok: 'Cancelled. It was within 24 hours, so the session is still charged.' };
			return { ok: result.refunded_cents ? `Cancelled. ${formatCents(result.refunded_cents)} taken off your balance.` : 'Cancelled.' };
		})
};
