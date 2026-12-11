// book_session / cancel_booking: the locked booking functions members and the coach both use.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const ALICE = '00000000-0000-0000-0000-0000000a11ce';
const BOB = '00000000-0000-0000-0000-000000000b0b';
const coach = { role: 'authenticated', userId: COACH } as const;
const alice = { role: 'authenticated', userId: ALICE } as const;
const bob = { role: 'authenticated', userId: BOB } as const;

let db: PGlite;
let aliceId: string;
let bobId: string;
let danId: string; // no login

type Booked = { booking_id: string; status: string; waitlist_position: number | null; charged_cents: number };
type Cancelled = { status: string; refunded_cents: number; promoted_booking_id: string | null; promoted_member_id: string | null };

/** Each call is its own transaction in the real app; a savepoint stands in for that here. */
async function call<T>(sql: string, params: unknown[]): Promise<T> {
	await db.exec('savepoint call');
	try {
		const r = await db.query<{ r: T }>(sql, params);
		await db.exec('release savepoint call');
		return r.rows[0].r;
	} catch (e) {
		await db.exec('rollback to savepoint call');
		throw e;
	}
}
const book = (session: string, member: string | null = null) =>
	call<Booked>(`select public.book_session($1, $2) as r`, [session, member]);
const cancel = (booking: string) => call<Cancelled>(`select public.cancel_booking($1) as r`, [booking]);
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

/** A session starting `hours` from now (negative = already started). Created as the database owner. */
async function session(hours: number, capacity = 2): Promise<string> {
	await db.exec('savepoint mk; set local role postgres');
	const r = await db.query<{ id: string }>(
		`insert into public.sessions (starts_at, ends_at, capacity)
		 values (now() + make_interval(hours => $1::int), now() + make_interval(hours => $1::int + 2), $2) returning id`,
		[hours, capacity]
	);
	await db.exec('release savepoint mk');
	return r.rows[0].id;
}

async function balance(member: string): Promise<number> {
	const r = await db.query<{ b: number }>(
		`select coalesce(sum(amount_cents), 0)::int as b from public.ledger_entries where member_id = $1`,
		[member]
	);
	return r.rows[0].b;
}

beforeAll(async () => {
	db = await createTestDb();
	await db.query(
		`insert into auth.users (id, email) values ($1, 'c@example.test'), ($2, 'a@example.test'), ($3, 'b@example.test')`,
		[COACH, ALICE, BOB]
	);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);
	const m = await db.query<{ id: string }>(
		`insert into public.members (full_name, user_id) values ('Alice', $1), ('Bob', $2), ('Dan', null) returning id`,
		[ALICE, BOB]
	);
	[aliceId, bobId, danId] = m.rows.map((r) => r.id);
	await db.query(
		`insert into public.member_pricing (member_id, rate_cents) values ($1, 2000), ($2, 1500), ($3, 1800)`,
		[aliceId, bobId, danId]
	);
});

/** Run as the database owner, so the test can set up a session first, then switch user. */
async function as<T>(who: typeof alice | typeof coach | typeof bob, fn: () => Promise<T>) {
	return asUser(db, who, async (db) => {
		await db.exec('reset role');
		const r = await fn();
		return r;
	});
}

async function switchTo(userId: string) {
	await db.exec('set local role authenticated');
	await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })]);
}

describe('book_session', () => {
	it('a member books themselves and is charged their rate', async () => {
		const r = await as(alice, async () => {
			const s = await session(72);
			await switchTo(ALICE);
			const b = await book(s);
			return { b, balance: await balance(aliceId) };
		});
		expect(r.b).toMatchObject({ status: 'booked', charged_cents: 2000, waitlist_position: null });
		expect(r.balance).toBe(2000);
	});

	it('when full, the next person is waitlisted in order and not charged', async () => {
		const r = await as(coach, async () => {
			const s = await session(72, 1);
			await switchTo(COACH);
			const first = await book(s, aliceId);
			const second = await book(s, bobId);
			const third = await book(s, danId);
			return { first, second, third, bob: await balance(bobId), dan: await balance(danId) };
		});
		expect(r.first.status).toBe('booked');
		expect(r.second).toMatchObject({ status: 'waitlisted', waitlist_position: 1, charged_cents: 0 });
		expect(r.third).toMatchObject({ status: 'waitlisted', waitlist_position: 2 });
		expect([r.bob, r.dan]).toEqual([0, 0]);
	});

	it('a member cannot book someone else, book twice, or book a session that has started', async () => {
		const r = await as(alice, async () => {
			const future = await session(72);
			const started = await session(-1);
			await switchTo(ALICE);
			return {
				other: await err(book(future, bobId)),
				first: (await book(future)).status,
				twice: await err(book(future)),
				started: await err(book(started))
			};
		});
		expect(r).toEqual({
			other: expect.stringMatching(/not_allowed/),
			first: 'booked',
			twice: expect.stringMatching(/already_booked/),
			started: expect.stringMatching(/session_started/)
		});
	});

	it('the coach can book anyone, including members with no login and past sessions', async () => {
		const r = await as(coach, async () => {
			const past = await session(-3);
			await switchTo(COACH);
			return book(past, danId);
		});
		expect(r).toMatchObject({ status: 'booked', charged_cents: 1800 });
	});

	it('a logged-in user with no member record cannot book', async () => {
		const r = await as(coach, async () => {
			const s = await session(72);
			await switchTo(COACH); // the coach has no member record of their own
			return err(book(s));
		});
		expect(r).toMatch(/no_member_record/);
	});

	it('anonymous visitors cannot call it', async () => {
		await expect(asUser(db, { role: 'anon' }, (db) => db.query(`select public.book_session(gen_random_uuid())`))).rejects.toThrow(
			/permission denied/
		);
	});

	it('internal helpers are not callable by users', async () => {
		await expect(
			asUser(db, alice, (db) => db.query(`select private.confirm_spot(gen_random_uuid(), gen_random_uuid(), now())`))
		).rejects.toThrow(/permission denied/);
	});
});

describe('cancel_booking', () => {
	it('48 hours before: cancelled and the charge reversed', async () => {
		const r = await as(alice, async () => {
			const s = await session(48);
			await switchTo(ALICE);
			const b = await book(s);
			return { c: await cancel(b.booking_id), balance: await balance(aliceId) };
		});
		expect(r.c).toMatchObject({ status: 'cancelled', refunded_cents: 2000 });
		expect(r.balance).toBe(0);
	});

	it('2 hours before: late cancel, still charged', async () => {
		const r = await as(alice, async () => {
			const s = await session(2);
			await switchTo(ALICE);
			const b = await book(s);
			return { c: await cancel(b.booking_id), balance: await balance(aliceId) };
		});
		expect(r.c).toMatchObject({ status: 'late_cancelled', refunded_cents: 0 });
		expect(r.balance).toBe(2000);
	});

	it('a freed spot goes to the first on the waitlist, charged once at their rate at promotion', async () => {
		const r = await as(coach, async () => {
			const s = await session(2, 1);
			await switchTo(COACH);
			const a = await book(s, aliceId);
			await book(s, bobId); // waitlist 1
			await book(s, danId); // waitlist 2
			await db.query(`update public.member_pricing set rate_cents = 1700 where member_id = $1`, [bobId]); // rate changed while waiting
			const c = await cancel(a.booking_id);
			const statuses = await db.query<{ member_id: string; status: string; waitlist_position: number | null }>(
				`select b.member_id, b.status, b.waitlist_position from public.bookings b join public.members m on m.id = b.member_id where b.session_id = $1 order by m.full_name`,
				[s]
			);
			return { c, statuses: statuses.rows, alice: await balance(aliceId), bob: await balance(bobId), dan: await balance(danId) };
		});
		expect(r.c).toMatchObject({ status: 'late_cancelled', promoted_member_id: bobId });
		expect(r.statuses).toEqual([
			{ member_id: aliceId, status: 'late_cancelled', waitlist_position: null },
			{ member_id: bobId, status: 'booked', waitlist_position: null },
			{ member_id: danId, status: 'waitlisted', waitlist_position: 2 }
		]);
		expect([r.alice, r.bob, r.dan]).toEqual([2000, 1700, 0]);
	});

	it('leaving the waitlist is free and promotes nobody', async () => {
		const r = await as(coach, async () => {
			const s = await session(1, 1);
			await switchTo(COACH);
			await book(s, aliceId);
			const w = await book(s, bobId);
			return { c: await cancel(w.booking_id), bob: await balance(bobId) };
		});
		expect(r.c).toMatchObject({ status: 'cancelled', refunded_cents: 0, promoted_member_id: null });
		expect(r.bob).toBe(0);
	});

	it("a member cannot cancel someone else's booking, or the same booking twice", async () => {
		const r = await as(alice, async () => {
			const s = await session(72);
			await switchTo(BOB);
			const bobs = await book(s);
			await switchTo(ALICE);
			const other = await err(cancel(bobs.booking_id));
			await switchTo(BOB);
			await cancel(bobs.booking_id);
			return { other, twice: await err(cancel(bobs.booking_id)) };
		});
		expect(r.other).toMatch(/not_allowed/);
		expect(r.twice).toMatch(/cannot_cancel/);
	});

	it('cancelling the free deal Saturday early never refunds it', async () => {
		const r = await as(coach, async () => {
			await db.query(`update public.member_pricing set weekly_deal = true where member_id = $1`, [aliceId]);
			// Week of Mon 4 Jan 2027 (Melbourne): Mon-Thu attended, then book Saturday.
			const ids: string[] = [];
			for (const day of ['04', '05', '06', '07', '09']) {
				const r = await db.query<{ id: string }>(
					`insert into public.sessions (starts_at, ends_at, capacity)
					 values (timestamp '2027-01-${day} 18:00' at time zone 'Australia/Melbourne',
					         timestamp '2027-01-${day} 20:00' at time zone 'Australia/Melbourne', 8) returning id`
				);
				ids.push(r.rows[0].id);
			}
			await switchTo(COACH);
			for (const s of ids.slice(0, 4)) {
				const b = await book(s, aliceId);
				await db.query(`update public.bookings set status = 'attended' where id = $1`, [b.booking_id]);
			}
			const sat = await book(ids[4], aliceId);
			const applied = await db.query(`select week_start::text from public.weekly_deal_applied where member_id = $1`, [aliceId]);
			const c = await cancel(sat.booking_id);
			return { sat, applied: applied.rows, c, balance: await balance(aliceId) };
		});
		expect(r.sat).toMatchObject({ status: 'booked', charged_cents: 0 });
		expect(r.applied).toEqual([{ week_start: '2027-01-04' }]);
		expect(r.c.refunded_cents).toBe(0);
		expect(r.balance).toBe(4 * 2000);
	});
});
