import { createServerClient } from '@supabase/ssr';
import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';
import type { AppRole } from './app';
import type { Database } from '#lib/database.types.js';

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.supabase = createServerClient<Database>(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
		cookies: {
			getAll: () => event.cookies.getAll(),
			setAll: (cookies) => {
				for (const { name, value, options } of cookies) {
					event.cookies.set(name, value, { ...options, path: '/' });
				}
			}
		}
	});

	// getClaims() checks the login token's signature. With Supabase's asymmetric signing keys (the default
	// for new projects) that happens right here, with no trip to the Auth server, so every page is faster.
	// On a project still using a shared secret it asks the Auth server instead, like getUser() did.
	// Either way a forged or expired cookie is never trusted.
	const { data: auth } = await event.locals.supabase.auth.getClaims();
	const claims = auth?.claims;
	const user = claims?.sub ? { id: claims.sub, email: typeof claims.email === 'string' ? claims.email : null } : null;
	event.locals.user = user;
	event.locals.role = null;

	if (user) {
		const { data } = await event.locals.supabase
			.from('profiles')
			.select('role')
			.eq('user_id', user.id)
			.maybeSingle();
		event.locals.role = (data?.role as AppRole | undefined) ?? 'member';
	}

	// Coach screens. The database enforces the same rule through RLS; this just keeps members out of the UI.
	if (event.url.pathname.startsWith('/coach')) {
		if (!user) redirect(303, `/login?next=${encodeURIComponent(event.url.pathname)}`);
		if (event.locals.role !== 'coach') redirect(303, '/');
	}

	const response = await resolve(event, {
		filterSerializedResponseHeaders: (name) => name === 'content-range' || name === 'x-supabase-api-version'
	});
	// Browser security headers for app-rendered pages (netlify.toml only covers static files).
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	return response;
};
