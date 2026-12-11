import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const ALICE = '00000000-0000-0000-0000-0000000a11ce';
const coach = { role: 'authenticated', userId: COACH } as const;
const alice = { role: 'authenticated', userId: ALICE } as const;

let db: PGlite;
let m1: string;
let m2: string;
let m3: string;
let sessionId: string; // capacity 1

const uuid = () => crypto.randomUUID();
/** One coach_post call. In the app each call is its own transaction; here a savepoint plays that role. */
async function post(p: unknown) {
	await db.exec('savepoint call');
	try {
		await db.query(`select public.coach_post($1::jsonb)`, [JSON.stringify(p)]);
		await db.exec('release savepoint call');
	} catch (e) {
		await db.exec('rollback to savepoint call');
		throw e;
	}
}

async function rows<T>(sql: string, params: unknown[] = []) {
	return (await db.query<T>(sql, params)).rows;
}

beforeAll(async () => {
	db = await createTestDb();
	await db.query(`insert into auth.users (id, email) values ($1, 'c@example.test'), ($2, 'a@example.test')`, [COACH, ALICE]);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);
	const m = await rows<{ id: string }>(
		`insert into public.members (full_name, user_id) values ('One', $1), ('Two', null), ('Three', null) returning id`,
		[ALICE]
	);
	[m1, m2, m3] = m.map((r) => r.id);
	sessionId = (
		await rows<{ id: string }>(
			`insert into public.sessions (starts_at, ends_at, capacity) values ('2027-01-04 07:00Z', '2027-01-04 09:00Z', 1) returning id`
		)
	)[0].id;
});

describe('generate_sessions', () => {
	it('creates each weekly session at local Melbourne time, and is safe to run twice', async () => {
		const result = await asUser(db, coach, async (db) => {
			const series = (
				await db.query<{ id: string }>(
					`insert into public.session_series (weekday, start_time, end_time, capacity)
					 values (1, '18:00', '20:00', 12) returning id`
				)
			).rows[0].id;
			const first = await db.query<{ n: number }>(`select public.generate_sessions($1, '2027-01-01', '2027-01-31') as n`, [series]);
			const again = await db.query<{ n: number }>(`select public.generate_sessions($1, '2027-01-01', '2027-01-31') as n`, [series]);
			const winter = await db.query<{ n: number }>(`select public.generate_sessions($1, '2027-07-05', '2027-07-05') as n`, [series]);
			const starts = await db.query<{ s: string }>(
				`select to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as s from public.sessions where series_id = $1 order by starts_at`,
				[series]
			);
			return { first: first.rows[0].n, again: again.rows[0].n, winter: winter.rows[0].n, starts: starts.rows.map((r) => r.s) };
		});
		expect(result.first).toBe(4);
		expect(result.again).toBe(0);
		expect(result.winter).toBe(1);
		// 6pm AEDT (UTC+11) in January, 6pm AEST (UTC+10) in July
		expect(result.starts).toEqual(['2027-01-04 07:00', '2027-01-11 07:00', '2027-01-18 07:00', '2027-01-25 07:00', '2027-07-05 08:00']);
	});

	it('refuses members', async () => {
		await expect(
			asUser(db, alice, (db) => db.query(`select public.generate_sessions(gen_random_uuid(), '2027-01-01', '2027-01-02')`))
		).rejects.toThrow(/only the coach/);
	});
});

describe('coach_post', () => {
	it('refuses members', async () => {
		await expect(asUser(db, alice, (db) => db.query(`select public.coach_post('{}'::jsonb)`))).rejects.toThrow(/only the coach/);
	});

	it('books up to capacity, then refuses with session_full; waitlist gets positions in order', async () => {
		const r = await asUser(db, coach, async () => {
			const b1 = uuid();
			await post({
				new_bookings: [{ id: b1, session_id: sessionId, member_id: m1, status: 'booked' }],
				ledger: [{ member_id: m1, booking_id: b1, type: 'charge', amount_cents: 2000 }]
			});
			const full = await post({ new_bookings: [{ id: uuid(), session_id: sessionId, member_id: m2, status: 'booked' }] }).then(
				() => 'ok',
				(e: Error) => e.message
			);
			return { full };
		});
		expect(r.full).toMatch(/session_full/);
	});

	it('numbers the waitlist 1, 2, ...', async () => {
		const positions = await asUser(db, coach, async () => {
			await post({ new_bookings: [{ id: uuid(), session_id: sessionId, member_id: m1, status: 'booked' }] });
			await post({ new_bookings: [{ id: uuid(), session_id: sessionId, member_id: m2, status: 'waitlisted' }] });
			await post({ new_bookings: [{ id: uuid(), session_id: sessionId, member_id: m3, status: 'waitlisted' }] });
			return rows<{ p: number }>(`select waitlist_position as p from public.bookings where status = 'waitlisted' order by p`);
		});
		expect(positions).toEqual([{ p: 1 }, { p: 2 }]);
	});

	it('is all or nothing: a bad ledger entry undoes the booking too', async () => {
		const count = await asUser(db, coach, async () => {
			const b = uuid();
			await post({
				new_bookings: [{ id: b, session_id: sessionId, member_id: m1, status: 'booked' }],
				ledger: [{ member_id: m1, booking_id: b, type: 'charge', amount_cents: -5 }]
			}).catch(() => undefined);
			return rows<{ n: number }>(`select count(*)::int as n from public.bookings`);
		});
		expect(count).toEqual([{ n: 0 }]);
	});

	it('never charges a booking twice', async () => {
		const err = await asUser(db, coach, async () => {
			const b = uuid();
			await post({ new_bookings: [{ id: b, session_id: sessionId, member_id: m1, status: 'booked' }] });
			const charge = { member_id: m1, booking_id: b, type: 'charge', amount_cents: 2000 };
			await post({ ledger: [charge] });
			return post({ ledger: [charge] }).then(() => 'ok', (e: Error) => e.message);
		});
		expect(err).toMatch(/one_charge_per_booking/);
	});

	it('refuses a stale update (e.g. excusing the same no-show twice)', async () => {
		const err = await asUser(db, coach, async () => {
			const b = uuid();
			await post({ new_bookings: [{ id: b, session_id: sessionId, member_id: m1, status: 'booked' }] });
			const excuse = { id: b, from_status: 'booked', status: 'excused', excuse_reason: 'Sick' };
			await post({ booking_updates: [excuse] });
			return post({ booking_updates: [excuse] }).then(() => 'ok', (e: Error) => e.message);
		});
		expect(err).toMatch(/booking_changed/);
	});

	it('refuses promoting off the waitlist into a full session', async () => {
		const err = await asUser(db, coach, async () => {
			const w = uuid();
			await post({ new_bookings: [{ id: uuid(), session_id: sessionId, member_id: m1, status: 'booked' }] });
			await post({ new_bookings: [{ id: w, session_id: sessionId, member_id: m2, status: 'waitlisted' }] });
			return post({ booking_updates: [{ id: w, from_status: 'waitlisted', status: 'booked' }] }).then(
				() => 'ok',
				(e: Error) => e.message
			);
		});
		expect(err).toMatch(/session_full/);
	});

	it('cancel and promote in one go: spot moves to the waitlisted member', async () => {
		const r = await asUser(db, coach, async () => {
			const b = uuid();
			const w = uuid();
			await post({ new_bookings: [{ id: b, session_id: sessionId, member_id: m1, status: 'booked' }] });
			await post({ new_bookings: [{ id: w, session_id: sessionId, member_id: m2, status: 'waitlisted' }] });
			await post({
				booking_updates: [
					{ id: b, from_status: 'booked', status: 'cancelled', cancelled_at: '2027-01-01T00:00:00Z' },
					{ id: w, from_status: 'waitlisted', status: 'booked' }
				],
				ledger: [{ member_id: m2, booking_id: w, type: 'charge', amount_cents: 1500 }]
			});
			return rows<{ member_id: string; status: string; waitlist_position: number | null }>(
				`select member_id, status, waitlist_position from public.bookings order by created_at, status`
			);
		});
		expect(r).toEqual(
			expect.arrayContaining([
				{ member_id: m1, status: 'cancelled', waitlist_position: null },
				{ member_id: m2, status: 'booked', waitlist_position: null }
			])
		);
	});

	it('applies the weekly deal only once per week, rolling back a second attempt entirely', async () => {
		const r = await asUser(db, coach, async () => {
			const deal = { member_id: m1, week_start: '2027-01-04' };
			const creditEntry = { member_id: m1, booking_id: null, type: 'credit', amount_cents: -2000, note: '4-for-5 deal' };
			await post({ ledger: [creditEntry], deal_weeks: [deal] });
			const second = await post({ ledger: [creditEntry], deal_weeks: [deal] }).then(() => 'ok', (e: Error) => e.message);
			const credits = await rows<{ n: number }>(`select count(*)::int as n from public.ledger_entries where type = 'credit'`);
			return { second, credits: credits[0].n };
		});
		expect(r.second).toMatch(/weekly_deal_applied_pkey|duplicate key/);
		expect(r.credits).toBe(1);
	});
});
