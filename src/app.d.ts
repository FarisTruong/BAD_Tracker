// See https://svelte.dev/docs/kit/types#app.d.ts
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/database.types.js';

export type AppRole = 'member' | 'coach';

declare global {
	namespace App {
		interface Locals {
			/** Supabase client acting as the logged-in user (RLS applies). */
			supabase: SupabaseClient<Database>;
			/** From a verified login token (getClaims); null when logged out. */
			user: { id: string; email: string | null } | null;
			role: AppRole | null;
		}
		// interface Error {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
