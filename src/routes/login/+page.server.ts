import { fail, redirect } from '@sveltejs/kit';
import { safeNext } from '#lib/server/redirect.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
	return { confirmError: url.searchParams.get('error') === 'confirm' };
};

function readForm(form: FormData) {
	return {
		email: String(form.get('email') ?? '').trim(),
		password: String(form.get('password') ?? ''),
		fullName: String(form.get('full_name') ?? '').trim()
	};
}

export const actions: Actions = {
	login: async ({ request, locals, url }) => {
		const { email, password } = readForm(await request.formData());
		if (!email || !password) return fail(400, { mode: 'login', email, message: 'Enter your email and password.' });

		const { error } = await locals.supabase.auth.signInWithPassword({ email, password });
		if (error) return fail(400, { mode: 'login', email, message: 'Email or password is wrong.' });

		redirect(303, safeNext(url.searchParams.get('next')));
	},

	signup: async ({ request, locals, url }) => {
		const { email, password, fullName } = readForm(await request.formData());
		if (!email || !fullName) return fail(400, { mode: 'signup', email, fullName, message: 'Enter your name and email.' });
		if (password.length < 8) {
			return fail(400, { mode: 'signup', email, fullName, message: 'Password needs at least 8 characters.' });
		}

		const { data, error } = await locals.supabase.auth.signUp({
			email,
			password,
			options: {
				data: { full_name: fullName },
				emailRedirectTo: `${url.origin}/auth/confirm`
			}
		});
		if (error) return fail(400, { mode: 'signup', email, fullName, message: error.message });

		// With email confirmation on there is no session yet: ask them to check their inbox.
		if (!data.session) return { mode: 'signup', checkEmail: true, email };
		redirect(303, '/');
	}
};
