import { attempt, check } from '#lib/server/actions.js';
import { integer, optionalDollars, requiredText, text } from '#lib/server/forms.js';
import { CLUB_TIME_ZONE, localDate } from '#lib/billing/index.js';
import { formatCents } from '#lib/billing/money.js';
import { maybe } from '#lib/server/coach.js';
import { FormError } from '#lib/server/forms.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const now = new Date().toISOString();
	const [series, squads, upcoming] = await Promise.all([
		supabase
			.from('session_series')
			.select('id, weekday, start_time, end_time, capacity, location, price_cents, active, squads(name)')
			.order('weekday')
			.order('start_time'),
		supabase.from('squads').select('id, name').order('name'),
		supabase
			.from('sessions')
			.select('series_id, starts_at')
			.is('deleted_at', null)
			.gte('starts_at', now)
			.order('starts_at', { ascending: false })
	]);
	// Last session already created for each series, so the coach knows when to create more.
	const lastOf = new Map<string, string>();
	for (const s of upcoming.data ?? []) if (s.series_id && !lastOf.has(s.series_id)) lastOf.set(s.series_id, s.starts_at);
	return {
		series: (series.data ?? []).map((s) => ({ ...s, last_session: lastOf.get(s.id) ?? null })),
		squads: squads.data ?? []
	};
};

function time(form: FormData, name: string, label: string): string {
	const value = requiredText(form, name, label);
	if (!/^\d{2}:\d{2}$/.test(value)) throw new FormError(`Enter ${label} as a time.`);
	return value;
}

export const actions: Actions = {
	create: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const start_time = time(form, 'start_time', 'a start time');
			const end_time = time(form, 'end_time', 'an end time');
			if (end_time <= start_time) throw new FormError('The end time must be after the start time.');
			check(
				await supabase.from('session_series').insert({
					weekday: integer(form, 'weekday', 'a day', { min: 1, max: 7 }),
					start_time,
					end_time,
					capacity: integer(form, 'capacity', 'the number of spots', { min: 1, max: 200 }),
					location: text(form, 'location'),
					squad_id: text(form, 'squad_id'),
					price_cents: optionalDollars(form, 'price', 'a price')
				})
			);
			return { ok: 'Weekly session added. Now create its sessions for the coming weeks.' };
		}),

	generate: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const seriesId = requiredText(form, 'series_id', 'a weekly session');
			const weeks = integer(form, 'weeks', 'the number of weeks', { min: 1, max: 52 });
			// Starts today unless a date is picked, which can be in the past to fill in missed sessions.
			const fromText = text(form, 'from');
			if (fromText && !/^\d{4}-\d{2}-\d{2}$/.test(fromText)) throw new FormError('Pick a start date.');
			const from = fromText ?? localDate(new Date(), CLUB_TIME_ZONE);
			const to = new Date(Date.parse(`${from}T12:00:00Z`) + (weeks * 7 - 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
			const result = await supabase.rpc('generate_sessions', {
				p_series_id: seriesId,
				p_from: from,
				p_to: to
			});
			check(result);
			const n = result.data ?? 0;
			return { ok: n ? `Created ${n} ${n === 1 ? 'session' : 'sessions'}.` : 'Those sessions already exist.' };
		}),

	toggle: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const active = form.get('active') === 'true';
			check(await supabase.from('session_series').update({ active }).eq('id', requiredText(form, 'series_id')));
			return { ok: active ? 'Weekly session turned back on.' : 'Weekly session paused. Sessions already created are kept.' };
		}),

	deleteSeries: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const r = maybe(
				await supabase.rpc('delete_series', { p_series_id: requiredText(await request.formData(), 'series_id') })
			) as { sessions_removed: number; sessions_kept: number };
			const kept = r.sessions_kept
				? ` ${r.sessions_kept} past or cancelled ${r.sessions_kept === 1 ? 'session was' : 'sessions were'} kept because of their booking history.`
				: '';
			return { ok: `Weekly session deleted, with ${r.sessions_removed} of its unbooked ${r.sessions_removed === 1 ? 'session' : 'sessions'}.${kept}` };
		}),

	spots: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const capacity = integer(form, 'capacity', 'the number of spots', { min: 1, max: 200 });
			const r = maybe(
				await supabase.rpc('set_series_capacity', { p_series_id: requiredText(form, 'series_id'), p_capacity: capacity })
			) as { updated: number; skipped: number; promoted: number };
			const parts = [`Now ${capacity} spots. ${r.updated} upcoming ${r.updated === 1 ? 'session' : 'sessions'} updated.`];
			if (r.promoted) parts.push(`${r.promoted} moved up off waitlists and charged.`);
			if (r.skipped)
				parts.push(`${r.skipped} already had more than ${capacity} booked, so ${r.skipped === 1 ? 'it keeps' : 'they keep'} their spots.`);
			return { ok: parts.join(' ') };
		}),

	price: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const id = requiredText(form, 'series_id');
			const price_cents = optionalDollars(form, 'price', 'a price');
			check(await supabase.from('session_series').update({ price_cents }).eq('id', id));
			// Upcoming sessions follow the new price for anyone who books from now on. Charges already made never change.
			check(
				await supabase.from('sessions').update({ price_cents }).eq('series_id', id).gt('starts_at', new Date().toISOString())
			);
			return {
				ok:
					price_cents === null
						? 'Upcoming sessions now charge each player their own rate.'
						: `Upcoming sessions now cost ${formatCents(price_cents)} for everyone. Existing bookings keep their price.`
			};
		})
};
