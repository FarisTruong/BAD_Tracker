import { error, redirect } from '@sveltejs/kit';
import { attempt, check } from '#lib/server/actions.js';
import { requiredText } from '#lib/server/forms.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const squad = await supabase.from('squads').select('id, name').eq('id', params.id).maybeSingle();
	if (!squad.data) error(404, 'Squad not found');
	const [inSquad, members] = await Promise.all([
		supabase.from('squad_members').select('member_id').eq('squad_id', params.id),
		supabase.from('members').select('id, full_name, active').order('full_name')
	]);
	const ids = new Set((inSquad.data ?? []).map((r) => r.member_id));
	const all = members.data ?? [];
	return {
		squad: squad.data,
		members: all.filter((m) => ids.has(m.id)),
		others: all.filter((m) => !ids.has(m.id) && m.active)
	};
};

export const actions: Actions = {
	rename: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const name = requiredText(await request.formData(), 'name', 'a squad name');
			check(await supabase.from('squads').update({ name }).eq('id', params.id));
			return { ok: 'Squad renamed.' };
		}),
	add: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const member_id = requiredText(await request.formData(), 'member_id', 'a member');
			check(await supabase.from('squad_members').insert({ squad_id: params.id, member_id }));
			return { ok: 'Added to squad.' };
		}),
	remove: ({ request, params, locals: { supabase } }) =>
		attempt(async () => {
			const member_id = requiredText(await request.formData(), 'member_id', 'a member');
			check(await supabase.from('squad_members').delete().eq('squad_id', params.id).eq('member_id', member_id));
			return { ok: 'Removed from squad.' };
		}),
	delete: async ({ params, locals: { supabase } }) => {
		const result = await attempt(async () => {
			check(await supabase.from('squads').delete().eq('id', params.id));
		});
		if (result) return result;
		redirect(303, '/coach/squads');
	}
};
