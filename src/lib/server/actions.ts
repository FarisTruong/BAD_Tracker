import { fail } from '@sveltejs/kit';
import { CoachError } from './coach';
import { FormError } from './forms';

/** Run a form action body; turn expected problems into a message shown on the page. */
export async function attempt<T>(fn: () => Promise<T>) {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof CoachError || e instanceof FormError) return fail(400, { error: e.message });
		throw e;
	}
}

/** Throw a readable error from a Supabase response. */
export function check(result: { error: { message: string } | null }): void {
	if (result.error) throw new CoachError(result.error.message);
}
