import { attempt, check } from '#lib/server/actions.js';
import { checkbox, dollars, requiredText, text } from '#lib/server/forms.js';
import { formatCents } from '#lib/billing/money.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const [members, balances, pricing, squads] = await Promise.all([
		supabase.from('members').select('id, full_name, phone, active, user_id').order('full_name'),
		supabase.from('member_balances').select('member_id, balance_cents'),
		supabase.from('member_pricing').select('member_id, rate_cents, weekly_deal'),
		supabase.from('squads').select('id, name').order('name')
	]);
	const balanceOf = new Map((balances.data ?? []).map((b) => [b.member_id, b.balance_cents ?? 0]));
	const pricingOf = new Map((pricing.data ?? []).map((p) => [p.member_id, p]));
	return {
		squads: squads.data ?? [],
		members: (members.data ?? []).map((m) => ({
			...m,
			balance_cents: balanceOf.get(m.id) ?? 0,
			rate_cents: pricingOf.get(m.id)?.rate_cents ?? null,
			weekly_deal: pricingOf.get(m.id)?.weekly_deal ?? false
		}))
	};
};

export const actions: Actions = {
	create: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const form = await request.formData();
			const full_name = requiredText(form, 'full_name', 'a name');
			const rate = dollars(form, 'rate', 'a session rate');
			const member = await supabase
				.from('members')
				.insert({ full_name, phone: text(form, 'phone') })
				.select('id')
				.single();
			check(member);
			check(
				await supabase
					.from('member_pricing')
					.insert({ member_id: member.data!.id, rate_cents: rate, weekly_deal: checkbox(form, 'weekly_deal') })
			);
			const squadIds = form.getAll('squad_id').map(String);
			if (squadIds.length) {
				check(
					await supabase
						.from('squad_members')
						.insert(squadIds.map((squad_id) => ({ squad_id, member_id: member.data!.id })))
				);
			}
			return { ok: `Added ${full_name} at ${formatCents(rate)} a session.` };
		})
};
