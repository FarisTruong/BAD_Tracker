import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals: { supabase, user }, url }) => {
	if (!user) redirect(303, `/login?next=${encodeURIComponent(url.pathname)}`);
	// RLS only returns the member record linked to this login, if there is one.
	const member = await supabase.from('members').select('id, full_name, active').eq('user_id', user.id).maybeSingle();
	return { member: member.data };
};
