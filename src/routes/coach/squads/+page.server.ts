import { attempt, check } from '#lib/server/actions.js';
import { requiredText } from '#lib/server/forms.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const squads = await supabase.from('squads').select('id, name, squad_members(count)').order('name');
	return { squads: (squads.data ?? []).map((s) => ({ id: s.id, name: s.name, count: s.squad_members[0]?.count ?? 0 })) };
};

export const actions: Actions = {
	create: ({ request, locals: { supabase } }) =>
		attempt(async () => {
			const name = requiredText(await request.formData(), 'name', 'a squad name');
			check(await supabase.from('squads').insert({ name }));
			return { ok: `Squad "${name}" created.` };
		})
};
