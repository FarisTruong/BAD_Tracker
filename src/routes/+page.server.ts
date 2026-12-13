import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Logged-in people go straight to their own home: the coach to the coach screens, players to their account.
export const load: PageServerLoad = ({ locals }) => {
	if (locals.role === 'coach') redirect(303, '/coach');
	if (locals.user) redirect(303, '/me');
};
