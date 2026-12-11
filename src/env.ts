import { defineEnvVars } from '@sveltejs/kit/env';

const required = (name: string) => (value: string | undefined) => {
	if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
	return value;
};

export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: {
		public: true,
		description: 'Supabase project URL (local: http://127.0.0.1:54321).',
		schema: required('PUBLIC_SUPABASE_URL')
	},
	PUBLIC_SUPABASE_PUBLISHABLE_KEY: {
		public: true,
		description: 'Supabase publishable (or legacy anon) key. Safe in the browser; RLS protects the data.',
		schema: required('PUBLIC_SUPABASE_PUBLISHABLE_KEY')
	}
});
