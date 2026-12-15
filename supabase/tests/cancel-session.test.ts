import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const ALICE = '00000000-0000-0000-0000-0000000a11ce';
const coach = { role: 'authenticated', userId: COACH } as const;
const alice = { role: 'authenticated', userId: ALICE } as const;

let db: PGlite;
let p: string[]; // 4 players at $20; p[0] is Alice's own record
let coachMember: string; // coaches at $30/h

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

/** A session `hoursAway` from now, 2 hours long. */
const newSession = (db: PGlite, capacity: number, hoursAway: number, seriesId: string | null = null) =>
	db
		.query<{ id: string }>(
			`insert into public.sessions (series_id, starts_at, ends_at, capacity)
			 values ($1, now() + make_interval(hours => $2), now() + make_interval(hours => $2 + 2), $3) returning id`,
			[seriesId, hoursAway, capacity]
		)
		.then((r) => r.rows[0].id);

beforeAll(async () => {
	db = await createTestDb();
	await db.query(`insert into auth.users (id, email) values ($1, 'c@example.test'), ($2, 'a@example.test')`, [COACH, ALICE]);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);
	p = (
		await db.query<{ id: string }>(
			`insert into public.members (full_name, user_id) values ('Alice', $1), ('B', null), ('C', null), ('D', null) returning id`,
			[ALICE]
		)
	).rows.map((r) => r.id);
	coachMember = (await db.query<{ id: string }>(`insert into public.members (full_name) values ('Sam') returning id`)).rows[0].id;
	await db.query(`insert into public.member_pricing (member_id, rate_cents) select unnest($1::uuid[]), 2000`, [p]);
	await db.query(`insert into public.member_pricing (member_id, rate_cents, coaching_rate_cents) values ($1, 2000, 3000)`, [coachMember]);
});

describe('cancelling a session', () => {
	it('refunds everyone (late cancellers too), clears the waitlist and reverses coaching pay', async () => {
		const r = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 2, 10); // 10 hours away: inside the 24-hour window
			for (const m of p.slice(0, 3)) await call(db, `select public.book_session($1, $2)`, [s, m]); // 2 booked, 1 waiting
			const firstBooking = (
				await db.query<{ id: string }>(`select id from public.bookings where session_id = $1 and member_id = $2`, [s, p[0]])
			).rows[0].id;
			await call(db, `select public.cancel_booking($1)`, [firstBooking]); // late cancel: charged; p[2] moves up
			await call(db, `select public.book_session($1, $2)`, [s, p[3]]); // waitlisted
			await call(db, `select public.add_session_coach($1, $2)`, [s, coachMember]);

			const before = await Promise.all([...p, coachMember].map((m) => balance(db, m)));
			const result = await call<{ r: unknown }>(db, `select public.cancel_session($1, 'Hall closed') as r`, [s]);
			const after = await Promise.all([...p, coachMember].map((m) => balance(db, m)));
			const statuses = (
				await db.query<{ status: string }>(`select distinct status::text from public.bookings where session_id = $1`, [s])
			).rows.map((x) => x.status);
			const session = (
				await db.query<{ cancelled: boolean; cancel_reason: string }>(
					`select cancelled_at is not null as cancelled, cancel_reason from public.sessions where id = $1`,
					[s]
				)
			).rows[0];
			return { before, result: result.r, after, statuses, session };
		});
		// Alice (late cancel) $20, B $20, C (promoted) $20, D waiting $0, coach -$60.
		expect(r.before).toEqual([2000, 2000, 2000, 0, -6000]);
		expect(r.result).toEqual({ refunded_people: 3, refunded_cents: 6000, removed_people: 3, coaches_reversed: 1 });
		expect(r.after).toEqual([0, 0, 0, 0, 0]);
		expect(r.statuses).toEqual(['cancelled']);
		expect(r.session).toEqual({ cancelled: true, cancel_reason: 'Hall closed' });
	});

	it('keeps every original charge and adds refunds, never deleting anything', async () => {
		const r = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 5, 72);
			await call(db, `select public.book_session($1, $2)`, [s, p[1]]);
			await call(db, `select public.cancel_session($1)`, [s]);
			return (
				await db.query<{ type: string; amount_cents: number; note: string | null }>(
					`select l.type, l.amount_cents, l.note from public.ledger_entries l join public.bookings b on b.id = l.booking_id
					 where b.session_id = $1 order by l.created_at, l.type`,
					[s]
				)
			).rows;
		});
		expect(r).toHaveLength(2);
		expect(r[0]).toMatchObject({ type: 'charge', amount_cents: 2000 });
		expect(r[1]).toMatchObject({ type: 'adjustment', amount_cents: -2000 });
		expect(r[1].note).toMatch(/^Session cancelled by coach: /);
	});

	it('nobody can be booked onto a cancelled session, by the coach or by changing spots', async () => {
		const r = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 1, 48);
			await call(db, `select public.cancel_session($1)`, [s]);
			return {
				book: await fails(call(db, `select public.book_session($1, $2)`, [s, p[1]])),
				twice: await fails(call(db, `select public.cancel_session($1)`, [s]))
			};
		});
		expect(r.book).toMatch(/session_cancelled/);
		expect(r.twice).toMatch(/already_cancelled/);
	});

	it('restoring reopens it for bookings', async () => {
		const status = await asUser(db, coach, async (db) => {
			const s = await newSession(db, 3, 48);
			await call(db, `select public.cancel_session($1)`, [s]);
			await call(db, `select public.restore_session($1)`, [s]);
			return (await call<{ r: { status: string } }>(db, `select public.book_session($1, $2) as r`, [s, p[1]])).r.status;
		});
		expect(status).toBe('booked');
	});

	it('creating weekly sessions again does not bring a cancelled one back', async () => {
		const r = await asUser(db, coach, async (db) => {
			const series = (
				await db.query<{ id: string }>(
					`insert into public.session_series (weekday, start_time, end_time, capacity) values (3, '18:00', '20:00', 8) returning id`
				)
			).rows[0].id;
			await db.query(`select public.generate_sessions($1, '2027-03-01', '2027-03-14')`, [series]);
			const first = (
				await db.query<{ id: string }>(`select id from public.sessions where series_id = $1 order by starts_at limit 1`, [series])
			).rows[0].id;
			await call(db, `select public.cancel_session($1)`, [first]);
			const created = (await db.query<{ n: number }>(`select public.generate_sessions($1, '2027-03-01', '2027-03-14') as n`, [series])).rows[0].n;
			const cancelled = (
				await db.query<{ n: number }>(
					`select count(*)::int as n from public.sessions where series_id = $1 and cancelled_at is not null`,
					[series]
				)
			).rows[0].n;
			return { created, cancelled };
		});
		expect(r).toEqual({ created: 0, cancelled: 1 });
	});

	it('only the coach can cancel', async () => {
		const s = await asUser(db, coach, async (db) => {
			const id = await newSession(db, 3, 48);
			await db.exec('commit');
			await db.exec('begin');
			return id;
		});
		expect(await asUser(db, alice, (db) => fails(db.query(`select public.cancel_session($1)`, [s])))).toMatch(/only the coach/);
	});
});
