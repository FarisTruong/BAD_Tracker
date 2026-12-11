// Real races need real parallel connections, which PGlite can't do. This starts a throwaway
// Postgres 17 server (embedded-postgres), applies the same migrations, and fires bookings and
// cancellations at the same moment from separate connections.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SUPABASE_BOOTSTRAP, migrations } from './pglite-supabase';

const PORT = 54000 + Math.floor(Math.random() * 900);
const dir = mkdtempSync(join(tmpdir(), 'bad-tracker-pg-'));
const server = new EmbeddedPostgres({ databaseDir: dir, port: PORT, user: 'postgres', password: 'postgres', persistent: false });
const connect = async () => {
	const c = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'postgres', database: 'postgres' });
	await c.connect();
	return c;
};

let admin: pg.Client;
const users: string[] = [];
const memberOf = new Map<string, string>();

/** Run one RPC as a logged-in user, in its own transaction on its own connection. */
async function asUser<T>(userId: string, sql: string, params: unknown[], holdMs = 0): Promise<T> {
	const c = await connect();
	try {
		await c.query('begin');
		await c.query('set local role authenticated');
		await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })]);
		const r = await c.query(sql, params);
		if (holdMs) await c.query('select pg_sleep($1)', [holdMs / 1000]); // keep the transaction (and its lock) open
		await c.query('commit');
		return r.rows[0].r as T;
	} finally {
		await c.end();
	}
}
const book = (user: string, session: string, holdMs = 0) =>
	asUser<{ status: string; booking_id: string }>(user, 'select public.book_session($1) as r', [session], holdMs);
const cancel = (user: string, booking: string) =>
	asUser<{ status: string; promoted_member_id: string | null }>(user, 'select public.cancel_booking($1) as r', [booking]);

async function newSession(capacity: number): Promise<string> {
	const r = await admin.query(
		`insert into public.sessions (starts_at, ends_at, capacity) values (now() + interval '3 days', now() + interval '3 days 2 hours', $1) returning id`,
		[capacity]
	);
	return r.rows[0].id;
}

beforeAll(async () => {
	await server.initialise();
	await server.start();
	admin = await connect();
	await admin.query(SUPABASE_BOOTSTRAP);
	for (const { sql } of migrations()) await admin.query(sql);
	for (let i = 0; i < 4; i++) {
		const id = crypto.randomUUID();
		users.push(id);
		await admin.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `u${i}@example.test`]);
		const m = await admin.query(`insert into public.members (full_name, user_id) values ($1, $2) returning id`, [`Player ${i}`, id]);
		memberOf.set(id, m.rows[0].id);
		await admin.query(`insert into public.member_pricing (member_id, rate_cents) values ($1, 2000)`, [m.rows[0].id]);
	}
}, 180_000);

afterAll(async () => {
	await admin?.end();
	await server.stop();
	rmSync(dir, { recursive: true, force: true });
});

describe('two people booking the last spot at the same moment', () => {
	it('one gets it and one is waitlisted, every time (20 races)', async () => {
		for (let round = 0; round < 20; round++) {
			const s = await newSession(1);
			const results = await Promise.all([book(users[0], s), book(users[1], s)]);
			expect(results.map((r) => r.status).sort()).toEqual(['booked', 'waitlisted']);
			const charges = await admin.query(
				`select count(*)::int as n from public.ledger_entries l join public.bookings b on b.id = l.booking_id where b.session_id = $1`,
				[s]
			);
			expect(charges.rows[0].n).toBe(1);
		}
	}, 120_000);

	it('the second booking waits for the first to finish, then sees the spot is gone', async () => {
		const s = await newSession(1);
		const first = book(users[0], s, 1000); // holds the session lock for a second
		await new Promise((r) => setTimeout(r, 200));
		const started = Date.now();
		const second = await book(users[1], s);
		expect(Date.now() - started).toBeGreaterThan(500); // it had to wait for the lock
		expect((await first).status).toBe('booked');
		expect(second.status).toBe('waitlisted');
	}, 30_000);
});

describe('two cancellations at the same moment', () => {
	it('each freed spot goes to a different person on the waitlist', async () => {
		const s = await newSession(2);
		const a = await book(users[0], s);
		const b = await book(users[1], s);
		await book(users[2], s);
		await book(users[3], s);
		const results = await Promise.all([cancel(users[0], a.booking_id), cancel(users[1], b.booking_id)]);
		const promoted = results.map((r) => r.promoted_member_id).sort();
		expect(promoted).toEqual([memberOf.get(users[2]), memberOf.get(users[3])].sort());
		const booked = await admin.query(
			`select count(*)::int as n from public.bookings where session_id = $1 and status = 'booked'`,
			[s]
		);
		expect(booked.rows[0].n).toBe(2);
	}, 30_000);
});
