import { error } from '@sveltejs/kit';
import { attempt, check } from '#lib/server/actions.js';
import { checkbox, dollars, optionalDollars, requiredText, text, FormError } from '#lib/server/forms.js';
import { postCredit, recordPayment } from '#lib/server/coach.js';
import { formatCents } from '#lib/billing/money.js';
import { unpaidSessions } from '#lib/billing/unpaid.js';
import { describeBalance } from '#lib/format.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const member = await supabase.from('members').select('id, full_name, phone, active, user_id').eq('id', params.id).maybeSingle();
	if (!member.data) error(404, 'Member not found');

	const [pricing, ledger, profiles, linkedMembers, squads, allSquads, coached] = await Promise.all([
		supabase.from('member_pricing').select('rate_cents, weekly_deal, coaching_rate_cents').eq('member_id', params.id).maybeSingle(),
		supabase
			.from('ledger_entries')
			.select('id, booking_id, type, amount_cents, payment_method, note, created_at, bookings(sessions(starts_at, squads(name)))')
			.eq('member_id', params.id)
			.order('created_at'),
		supabase.from('profiles').select('user_id, email, full_name, role').order('created_at', { ascending: false }),
		supabase.from('members').select('user_id').not('user_id', 'is', null),
		supabase.from('squad_members').select('squads(id, name)').eq('member_id', params.id),
		supabase.from('squads').select('id, name').order('name'),
		supabase
			.from('session_coaches')
			.select('session_id, minutes, hourly_rate_cents, pay_cents, sessions(starts_at, squads(name))')
			.eq('member_id', params.id)
	]);

	// Running balance, oldest first, then show newest first.
	let running = 0;
	const history = (ledger.data ?? [])
		.map((e) => {
			running += e.amount_cents;
			return { ...e, session_starts_at: e.bookings?.sessions?.starts_at ?? null, balance_after: running };
		})
		.reverse();

	const unpaid = unpaidSessions(
		(ledger.data ?? []).map((e) => ({
			booking_id: e.booking_id,
			amount_cents: e.amount_cents,
			created_at: e.created_at,
			note: e.note,
			session_starts_at: e.bookings?.sessions?.starts_at ?? null,
			session_label: e.bookings?.sessions?.squads?.name ?? null
		}))
	);

	const taken = new Set((linkedMembers.data ?? []).map((m) => m.user_id));
	const allProfiles = profiles.data ?? [];

	return {
		member: member.data,
		pricing: pricing.data,
		balance_cents: running,
		unpaid,
		history,
		linkedProfile: allProfiles.find((p) => p.user_id === member.data!.user_id) ?? null,
		unlinkedProfiles: allProfiles.filter((p) => !taken.has(p.user_id)),
		squads: (squads.data ?? []).flatMap((s) => (s.squads ? [s.squads] : [])),
		allSquads: allSquads.data ?? [],
		coached: (coached.data ?? [])
			.map((c) => ({ ...c, starts_at: c.sessions?.starts_at ?? '', squad: c.sessions?.squads?.name ?? null }))
			.sort((a, b) => b.starts_at.localeCompare(a.starts_at))
	};
};

async function balanceText(supabase: App.Locals['supabase'], memberId: string) {
	const b = await supabase.from('member_balances').select('balance_cents').eq('member_id', memberId).single();
	return describeBalance(b.data?.balance_cents ?? 0).text;
}

export const actions: Actions = {
	squads: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const chosen = new Set((await request.formData()).getAll('squad_id').map(String));
			const current = await supabase.from('squad_members').select('squad_id').eq('member_id', params.id);
			check(current);
			const had = new Set((current.data ?? []).map((r) => r.squad_id));
			const add = [...chosen].filter((id) => !had.has(id));
			const remove = [...had].filter((id) => !chosen.has(id));
			if (add.length) {
				check(await supabase.from('squad_members').insert(add.map((squad_id) => ({ squad_id, member_id: params.id }))));
			}
			if (remove.length) {
				check(await supabase.from('squad_members').delete().eq('member_id', params.id).in('squad_id', remove));
			}
			return { ok: chosen.size ? `Squads saved (${chosen.size}).` : 'Removed from all squads.' };
		}),
	details: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			check(
				await supabase
					.from('members')
					.update({ full_name: requiredText(form, 'full_name', 'a name'), phone: text(form, 'phone') })
					.eq('id', params.id)
			);
			return { ok: 'Details saved.' };
		}),

	active: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const active = (await request.formData()).get('active') === 'true';
			check(await supabase.from('members').update({ active }).eq('id', params.id));
			return { ok: active ? 'Member reactivated.' : 'Member deactivated. Their history and balance are kept.' };
		}),

	pricing: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const rate_cents = dollars(form, 'rate', 'a session rate');
			const coaching_rate_cents = optionalDollars(form, 'coaching_rate', 'an hourly coaching rate');
			if (coaching_rate_cents === 0) throw new FormError('Leave the coaching rate blank if they do not coach.');
			check(
				await supabase.from('member_pricing').upsert({
					member_id: params.id,
					rate_cents,
					coaching_rate_cents,
					weekly_deal: checkbox(form, 'weekly_deal'),
					updated_at: new Date().toISOString()
				})
			);
			return {
				ok: `Rate set to ${formatCents(rate_cents)}${coaching_rate_cents ? `, coaching ${formatCents(coaching_rate_cents)}/h` : ''}. Past charges and coaching pay keep their old amounts.`
			};
		}),

	link: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const user_id = requiredText(await request.formData(), 'user_id', 'an account to link');
			check(await supabase.from('members').update({ user_id }).eq('id', params.id));
			return { ok: 'Account linked. They can now log in and see their history.' };
		}),

	unlink: ({ params, locals: { supabase } }) =>
		attempt(async () => {
			check(await supabase.from('members').update({ user_id: null }).eq('id', params.id));
			return { ok: 'Account unlinked.' };
		}),

	payment: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const amount = dollars(form, 'amount', 'the amount paid');
			const method = form.get('method');
			if (method !== 'cash' && method !== 'transfer') throw new FormError('Choose cash or bank transfer.');
			await recordPayment(supabase, params.id, amount, method, text(form, 'note'));
			const how = method === 'cash' ? 'cash' : 'bank transfer';
			return { ok: `Payment of ${formatCents(amount)} (${how}) recorded. ${await balanceText(supabase, params.id)}.` };
		}),

	credit: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const amount = dollars(form, 'amount', 'the credit amount');
			await postCredit(supabase, params.id, amount, requiredText(form, 'note', 'what the credit is for'));
			return { ok: `Credit of ${formatCents(amount)} posted. ${await balanceText(supabase, params.id)}.` };
		})
};
