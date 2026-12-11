// Runs the real migrations in an in-memory Postgres (PGlite) with a minimal stand-in for
// Supabase's auth schema and roles. Lets us test schema, constraints and RLS without Docker.
// The full local stack (`npx supabase start` + `npx supabase test db`) is still the final check.
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'migrations');

// Mirrors what a Supabase project provides before any user migration runs.
export const SUPABASE_BOOTSTRAP = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;

  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;

  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

/** The migration files in the order Supabase applies them. */
export function migrations(): { file: string; sql: string }[] {
	return readdirSync(MIGRATIONS_DIR)
		.filter((f) => f.endsWith('.sql'))
		.sort()
		.map((file) => ({ file, sql: readFileSync(join(MIGRATIONS_DIR, file), 'utf8') }));
}

export async function createTestDb(): Promise<PGlite> {
	const db = new PGlite();
	await db.exec(SUPABASE_BOOTSTRAP);
	for (const { file, sql } of migrations()) {
		try {
			await db.exec(sql);
		} catch (err) {
			throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
		}
	}
	return db;
}

type Role = { role: 'anon' } | { role: 'authenticated'; userId: string };

/** Run queries as a Supabase API caller, inside a transaction that is always rolled back. */
export async function asUser<T>(db: PGlite, who: Role, fn: (db: PGlite) => Promise<T>): Promise<T> {
	await db.exec('begin');
	try {
		await db.exec(`set local role ${who.role}`);
		const claims = who.role === 'authenticated' ? { sub: who.userId, role: 'authenticated' } : { role: 'anon' };
		await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
		return await fn(db);
	} finally {
		await db.exec('rollback');
	}
}
