import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const coach = { role: 'authenticated', userId: COACH } as const;

let db: PGlite;
let cheap: string; // $20 a session
let dear: string; // $40 a session

const sessionAt = async (startsUtc: string, price: number | null) =>
	(
		await db.query<{ id: string }>(
			`insert into public.sessions (starts_at, ends_at, capacity, price_cents)
			 values ($1::timestamptz, $1::timestamptz + interval '2 hours', 10, $2) returning id`,
			[startsUtc, price]
		)
	).rows[0].id;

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
const book = (db: PGlite, session: string, member: string) =>
	call<{ c: number }>(db, `select (public.book_session($1, $2) ->> 'charged_cents')::int as c`, [session, member]).then((r) => r.c);

beforeAll(async () => {
	db = await createTestDb();
	await db.query(`insert into auth.users (id, email) values ($1, 'c@example.test')`, [COACH]);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);
	[cheap, dear] = (
		await db.query<{ id: string }>(`insert into public.members (full_name) values ('Cheap'), ('Dear') returning id`)
	).rows.map((r) => r.id);
	await db.query(`insert into public.member_pricing (member_id, rate_cents) values ($1, 2000), ($2, 4000)`, [cheap, dear]);
});

describe('session prices', () => {
	it('a normal session charges each player their own rate', async () => {
		const monday = await sessionAt('2027-01-04 07:00Z', null);
		const r = await asUser(db, coach, async (db) => ({ cheap: await book(db, monday, cheap), dear: await book(db, monday, dear) }));
		expect(r).toEqual({ cheap: 2000, dear: 4000 });
	});

	it('a session with a price charges everyone that price (Friday night $50)', async () => {
		const friday = await sessionAt('2027-01-08 08:00Z', 5000);
		const r = await asUser(db, coach, async (db) => ({ cheap: await book(db, friday, cheap), dear: await book(db, friday, dear) }));
		expect(r).toEqual({ cheap: 5000, dear: 5000 });
	});

	it('changing a session price later never changes charges already made', async () => {
		const friday = await sessionAt('2027-01-22 08:00Z', 5000);
		const r = await asUser(db, coach, async (db) => {
			await book(db, friday, cheap);
			await db.query(`update public.sessions set price_cents = 6000 where id = $1`, [friday]);
			const after = await book(db, friday, dear);
			const charges = (
				await db.query<{ a: number }>(
					`select l.amount_cents as a from public.ledger_entries l join public.bookings b on b.id = l.booking_id
					 where b.session_id = $1 order by l.created_at, l.amount_cents`,
					[friday]
				)
			).rows.map((x) => x.a);
			return { after, charges };
		});
		expect(r.after).toBe(6000);
		expect(r.charges).toEqual([5000, 6000]);
	});

	it('weekly sessions created from a priced series get its price', async () => {
		const prices = await asUser(db, coach, async (db) => {
			const series = (
				await db.query<{ id: string }>(
					`insert into public.session_series (weekday, start_time, end_time, capacity, price_cents)
					 values (5, '19:00', '21:00', 12, 5000) returning id`
				)
			).rows[0].id;
			await db.query(`select public.generate_sessions($1, '2027-02-01', '2027-02-14')`, [series]);
			return (await db.query<{ p: number }>(`select price_cents as p from public.sessions where series_id = $1`, [series])).rows;
		});
		expect(prices).toEqual([{ p: 5000 }, { p: 5000 }]);
	});

	it('the 4-for-5 deal still makes a priced Saturday free', async () => {
		const charged = await asUser(db, coach, async (db) => {
			await db.query(`update public.member_pricing set weekly_deal = true where member_id = $1`, [cheap]);
			// Week of Mon 1 Mar 2027: attend 4 weekday sessions, then book the Saturday (priced $50).
			for (const day of ['01', '02', '03', '04']) {
				const s = await sessionAt(`2027-03-${day} 07:00Z`, null);
				await book(db, s, cheap);
				await db.query(`update public.bookings set status = 'attended' where session_id = $1`, [s]);
			}
			const saturday = await sessionAt('2027-03-06 00:00Z', 5000);
			return book(db, saturday, cheap);
		});
		expect(charged).toBe(0);
	});
});
