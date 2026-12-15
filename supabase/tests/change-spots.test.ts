import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const ALICE = '00000000-0000-0000-0000-0000000a11ce';
const coach = { role: 'authenticated', userId: COACH } as const;
const alice = { role: 'authenticated', userId: ALICE } as const;

let db: PGlite;
let players: string[]; // 7 players, each $20 a session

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
const fails = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

const newSession = (db: PGlite, capacity: number, seriesId: string | null = null, starts = '2027-06-07 08:00Z') =>
	db
		.query<{ id: string }>(
			`insert into public.sessions (series_id, starts_at, ends_at, capacity)
			 values ($1, $2::timestamptz, $2::timestamptz + interval '2 hours', $3) returning id`,
			[seriesId, starts, capacity]
		)
		.then((r) => r.rows[0].id);

const statuses = (db: PGlite, session: string) =>
	db
		.query<{ status: string; n: number }>(
			`select status::text, count(*)::int as n from public.bookings where session_id = $1 group by status order by status`,
			[session]
		)
		.then((r) => Object.fromEntries(r.rows.map((x) => [x.status, x.n])));

/** Books the first `n` players into the session, in order. */
async function bookPlayers(db: PGlite, session: string, n: number) {
	for (const p of players.slice(0, n)) await call(db, `select public.book_session($1, $2)`, [session, p]);
}

beforeAll(async () => {
	db = await createTestDb();
	await db.query(`insert into auth.users (id, email) values ($1, 'c@example.test'), ($2, 'a@example.test')`, [COACH, ALICE]);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);
	players = (
		await db.query<{ id: string }>(
			`insert into public.members (full_name) select 'Player ' || g from generate_series(1, 7) g returning id`
		)
	).rows.map((r) => r.id);
	await db.query(`insert into public.member_pricing (member_id, rate_cents) select unnest($1::uuid[]), 2000`, [players]);
});

describe('changing a session’s spots', () => {
	it('another court opens: 4 spots become 6, the first 2 on the waitlist move up and are charged', async () => {
		const r = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 4);
			await bookPlayers(db, s, 7); // 4 booked, 3 waitlisted
			const before = await statuses(db, s);
			const result = await call<{ r: { capacity: number; promoted: number } }>(
				db,
				`select public.set_session_capacity($1, 6) as r`,
				[s]
			);
			const movedUp = (
				await db.query<{ member_id: string }>(
					`select member_id from public.bookings where session_id = $1 and status = 'booked' order by created_at`,
					[s]
				)
			).rows.map((x) => x.member_id);
			const charges = (
				await db.query<{ n: number }>(
					`select count(*)::int as n from public.ledger_entries l join public.bookings b on b.id = l.booking_id
					 where b.session_id = $1 and l.type = 'charge'`,
					[s]
				)
			).rows[0].n;
			return { before, result: result.r, after: await statuses(db, s), movedUp, charges };
		});
		expect(r.before).toEqual({ booked: 4, waitlisted: 3 });
		expect(r.result).toEqual({ capacity: 6, promoted: 2 });
		expect(r.after).toEqual({ booked: 6, waitlisted: 1 });
		expect(r.movedUp).toEqual(players.slice(0, 6)); // waitlist order kept: players 5 and 6, not 7
		expect(r.charges).toBe(6);
	});

	it('more spots than people waiting: everyone moves up and the rest stay open', async () => {
		const r = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 2);
			await bookPlayers(db, s, 3);
			const result = await call<{ r: { promoted: number } }>(db, `select public.set_session_capacity($1, 10) as r`, [s]);
			return { promoted: result.r.promoted, after: await statuses(db, s) };
		});
		expect(r).toEqual({ promoted: 1, after: { booked: 3 } });
	});

	it('fewer spots is fine down to the number booked, but never removes anyone', async () => {
		const r = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 8);
			await bookPlayers(db, s, 5);
			const down = await call<{ r: { promoted: number } }>(db, `select public.set_session_capacity($1, 5) as r`, [s]);
			const tooFar = await fails(call(db, `select public.set_session_capacity($1, 4)`, [s]));
			const cap = (await db.query<{ c: number }>(`select capacity as c from public.sessions where id = $1`, [s])).rows[0].c;
			return { down: down.r.promoted, tooFar, cap, after: await statuses(db, s) };
		});
		expect(r.down).toBe(0);
		expect(r.tooFar).toMatch(/capacity_below_booked/);
		expect(r.cap).toBe(5);
		expect(r.after).toEqual({ booked: 5 });
	});

	it('a weekly session updates its upcoming sessions, skipping any already too full', async () => {
		const r = await asUser(db, coach, async (db) => {
			const series = (
				await db.query<{ id: string }>(
					`insert into public.session_series (weekday, start_time, end_time, capacity) values (1, '18:00', '20:00', 6) returning id`
				)
			).rows[0].id;
			const past = await newSession(db, 6, series, '2020-01-06 07:00Z');
			const full = await newSession(db, 6, series, '2027-07-05 08:00Z');
			const quiet = await newSession(db, 6, series, '2027-07-12 08:00Z');
			await bookPlayers(db, full, 6);
			await bookPlayers(db, quiet, 2);
			const result = await call<{ r: unknown }>(db, `select public.set_series_capacity($1, 4) as r`, [series]);
			const caps = (
				await db.query<{ id: string; capacity: number }>(
					`select id, capacity from public.sessions where series_id = $1`,
					[series]
				)
			).rows;
			const capOf = (id: string) => caps.find((c) => c.id === id)?.capacity;
			return { result: result.r, past: capOf(past), full: capOf(full), quiet: capOf(quiet) };
		});
		expect(r.result).toEqual({ updated: 1, skipped: 1, promoted: 0 });
		expect(r).toMatchObject({ past: 6, full: 6, quiet: 4 });
	});

	it('only the coach can change spots', async () => {
		const s = await asUser(db, coach, async (db) => {
			const id = await newSession(db, 4);
			await db.exec('commit');
			await db.exec('begin');
			return id;
		});
		const err = await asUser(db, alice, (db) => fails(db.query(`select public.set_session_capacity($1, 10)`, [s])));
		expect(err).toMatch(/only the coach/);
	});
});
