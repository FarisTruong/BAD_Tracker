import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const ALICE = '00000000-0000-0000-0000-0000000a11ce';
const coach = { role: 'authenticated', userId: COACH } as const;
const alice = { role: 'authenticated', userId: ALICE } as const;

let db: PGlite;
let player: string;

async function call<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
	await db.exec('savepoint call');
	try {
		const r = await db.query<T>(sql, params);
		await db.exec('release savepoint call');
		return r.rows[0];
	} catch (e) {
		await db.exec('rollback to savepoint call');
		throw e;
	}
}
const fails = (pr: Promise<unknown>) => pr.then(() => 'ok', (e: Error) => e.message);
const balance = (db: PGlite, m: string) =>
	db.query<{ b: number }>(`select balance_cents::int as b from public.member_balances where member_id = $1`, [m]).then((r) => r.rows[0].b);
const newSession = (db: PGlite, hoursAway: number, seriesId: string | null = null) =>
	db
		.query<{ id: string }>(
			`insert into public.sessions (series_id, starts_at, ends_at, capacity)
			 values ($1, now() + make_interval(hours => $2), now() + make_interval(hours => $2 + 2), 8) returning id`,
			[seriesId, hoursAway]
		)
		.then((r) => r.rows[0].id);
const newSeries = (db: PGlite) =>
	db
		.query<{ id: string }>(
			`insert into public.session_series (weekday, start_time, end_time, capacity) values (2, '18:00', '20:00', 8) returning id`
		)
		.then((r) => r.rows[0].id);

beforeAll(async () => {
	db = await createTestDb();
	await db.query(`insert into auth.users (id, email) values ($1, 'c@example.test'), ($2, 'a@example.test')`, [COACH, ALICE]);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);
	player = (await db.query<{ id: string }>(`insert into public.members (full_name) values ('B') returning id`)).rows[0].id;
	await db.query(`insert into public.member_pricing (member_id, rate_cents) values ($1, 2000)`, [player]);
});

describe('deleting a cancelled session', () => {
	it('hides it, keeps the money records, and the balance stays right', async () => {
		const r = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 72);
			await call(db, `select public.book_session($1, $2)`, [s, player]);
			await call(db, `select public.cancel_session($1)`, [s]);
			await call(db, `select public.delete_session($1)`, [s]);
			const row = (await db.query<{ deleted: boolean }>(`select deleted_at is not null as deleted from public.sessions where id = $1`, [s])).rows[0];
			const entries = (
				await db.query<{ n: number }>(
					`select count(*)::int as n from public.ledger_entries l join public.bookings b on b.id = l.booking_id where b.session_id = $1`,
					[s]
				)
			).rows[0].n;
			return { deleted: row.deleted, entries, balance: await balance(db, player) };
		});
		expect(r).toEqual({ deleted: true, entries: 2, balance: 0 });
	});

	it('only cancelled sessions can be deleted', async () => {
		const err = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 72);
			return fails(call(db, `select public.delete_session($1)`, [s]));
		});
		expect(err).toMatch(/cancel_first/);
	});

	it('a deleted weekly session date never comes back when creating sessions', async () => {
		const created = await asUser(db, coach, async (db) => {
			const series = await newSeries(db);
			await db.query(`select public.generate_sessions($1, '2027-04-01', '2027-04-07')`, [series]);
			const s = (await db.query<{ id: string }>(`select id from public.sessions where series_id = $1`, [series])).rows[0].id;
			await call(db, `select public.cancel_session($1)`, [s]);
			await call(db, `select public.delete_session($1)`, [s]);
			return (await db.query<{ n: number }>(`select public.generate_sessions($1, '2027-04-01', '2027-04-07') as n`, [series])).rows[0].n;
		});
		expect(created).toBe(0);
	});
});

describe('deleting a weekly session', () => {
	it('removes it and its unbooked sessions, keeping any with booking history', async () => {
		const r = await asUser(db, coach, async (db) => {
			const series = await newSeries(db);
			const past = await newSession(db, -48, series);
			const empty1 = await newSession(db, 48, series);
			const empty2 = await newSession(db, 216, series);
			await call(db, `select public.book_session($1, $2)`, [past, player]); // past session with history
			const result = await call<{ r: unknown }>(db, `select public.delete_series($1) as r`, [series]);
			const left = (
				await db.query<{ id: string; series_id: string | null }>(
					`select id, series_id from public.sessions where id = any($1::uuid[])`,
					[[past, empty1, empty2]]
				)
			).rows;
			const seriesLeft = (await db.query(`select 1 from public.session_series where id = $1`, [series])).rows.length;
			return { result: result.r, left, seriesLeft };
		});
		expect(r.result).toEqual({ sessions_removed: 2, sessions_kept: 1 });
		expect(r.left).toEqual([{ id: expect.any(String), series_id: null }]);
		expect(r.seriesLeft).toBe(0);
	});

	it('is refused while an upcoming session still has people on it', async () => {
		const err = await asUser(db, coach, async (db) => {
			const series = await newSeries(db);
			const s = await newSession(db, 48, series);
			await call(db, `select public.book_session($1, $2)`, [s, player]);
			return fails(call(db, `select public.delete_series($1)`, [series]));
		});
		expect(err).toMatch(/series_has_bookings/);
	});

	it('only the coach can delete', async () => {
		const series = await asUser(db, coach, async (db) => {
			const id = await newSeries(db);
			await db.exec('commit');
			await db.exec('begin');
			return id;
		});
		expect(await asUser(db, alice, (db) => fails(db.query(`select public.delete_series($1)`, [series])))).toMatch(/only the coach/);
	});
});
