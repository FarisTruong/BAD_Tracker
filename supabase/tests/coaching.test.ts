import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const ALICE = '00000000-0000-0000-0000-0000000a11ce';
const coach = { role: 'authenticated', userId: COACH } as const;
const alice = { role: 'authenticated', userId: ALICE } as const;

let db: PGlite;
let sam: string; // coaches, $30/h default
let lee: string; // coaches, $25/h default
let noRate: string; // doesn't coach
let session2h: string; // Mon 4 Jan 2027, 6pm to 8pm Melbourne
let session90: string; // 90 minutes

/** One call. In the app each RPC is its own transaction; here a savepoint plays that role. */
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

beforeAll(async () => {
	db = await createTestDb();
	await db.query(`insert into auth.users (id, email) values ($1, 'c@example.test'), ($2, 'a@example.test')`, [COACH, ALICE]);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);
	const m = (
		await db.query<{ id: string }>(
			`insert into public.members (full_name, user_id) values ('Sam', $1), ('Lee', null), ('Pat', null) returning id`,
			[ALICE]
		)
	).rows;
	[sam, lee, noRate] = m.map((r) => r.id);
	await db.query(
		`insert into public.member_pricing (member_id, rate_cents, coaching_rate_cents)
		 values ($1, 2000, 3000), ($2, 2000, 2500), ($3, 2000, null)`,
		[sam, lee, noRate]
	);
	const squad = (await db.query<{ id: string }>(`insert into public.squads (name) values ('Squad B') returning id`)).rows[0].id;
	session2h = (
		await db.query<{ id: string }>(
			`insert into public.sessions (squad_id, starts_at, ends_at, capacity) values ($1, '2027-01-04 07:00Z', '2027-01-04 09:00Z', 10) returning id`,
			[squad]
		)
	).rows[0].id;
	session90 = (
		await db.query<{ id: string }>(
			`insert into public.sessions (starts_at, ends_at, capacity) values ('2027-01-05 07:00Z', '2027-01-05 08:30Z', 10) returning id`
		)
	).rows[0].id;
});

const balance = (db: PGlite, member: string) =>
	db.query<{ b: number }>(`select balance_cents::int as b from public.member_balances where member_id = $1`, [member]).then((r) => r.rows[0].b);

describe('coaching pay', () => {
	it('credits full session length x their default hourly rate, with a clear note', async () => {
		const r = await asUser(db, coach, async (db) => {
			const pay = await call<{ p: number }>(db, `select public.add_session_coach($1, $2) as p`, [session2h, sam]);
			const entry = (await db.query<{ type: string; amount_cents: number; note: string }>(
				`select type, amount_cents, note from public.ledger_entries where member_id = $1`,
				[sam]
			)).rows;
			return { pay: pay.p, entry, balance: await balance(db, sam) };
		});
		expect(r.pay).toBe(6000);
		expect(r.entry).toEqual([{ type: 'credit', amount_cents: -6000, note: 'Coaching: Squad B, Mon 4 Jan, 2 h @ $30.00/h' }]);
		expect(r.balance).toBe(-6000);
	});

	it('uses a different rate for this session when given, and handles part hours', async () => {
		const r = await asUser(db, coach, async (db) => {
			const pay = await call<{ p: number }>(db, `select public.add_session_coach($1, $2, 3333) as p`, [session90, sam]);
			const row = (await db.query(`select minutes, hourly_rate_cents, pay_cents from public.session_coaches`)).rows;
			return { pay: pay.p, row };
		});
		// 1.5 h x $33.33 = $49.995 -> $50.00 (rounded to the cent)
		expect(r.pay).toBe(5000);
		expect(r.row).toEqual([{ minutes: 90, hourly_rate_cents: 3333, pay_cents: 5000 }]);
	});

	it('allows several coaches on one session, each paid their own rate', async () => {
		const r = await asUser(db, coach, async (db) => {
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]);
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, lee]);
			return { sam: await balance(db, sam), lee: await balance(db, lee) };
		});
		expect(r).toEqual({ sam: -6000, lee: -5000 });
	});

	it('never pays the same coach twice for one session', async () => {
		const err = await asUser(db, coach, async (db) => {
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]);
			return fails(call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]));
		});
		expect(err).toMatch(/already_coaching/);
	});

	it('refuses someone with no coaching rate unless a rate is given', async () => {
		const r = await asUser(db, coach, async (db) => ({
			none: await fails(call(db, `select public.add_session_coach($1, $2)`, [session2h, noRate])),
			given: (await call<{ p: number }>(db, `select public.add_session_coach($1, $2, 2000) as p`, [session2h, noRate])).p
		}));
		expect(r.none).toMatch(/no_coaching_rate/);
		expect(r.given).toBe(4000);
	});

	it('removing a coach reverses the pay with an adjustment, keeping the original credit', async () => {
		const r = await asUser(db, coach, async (db) => {
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]);
			const reversed = await call<{ p: number }>(db, `select public.remove_session_coach($1, $2) as p`, [session2h, sam]);
			const types = (await db.query<{ type: string; amount_cents: number }>(
				`select type, amount_cents from public.ledger_entries where member_id = $1 order by created_at, type`,
				[sam]
			)).rows;
			return { reversed: reversed.p, types, balance: await balance(db, sam) };
		});
		expect(r.reversed).toBe(6000);
		expect(r.types).toEqual(expect.arrayContaining([
			{ type: 'credit', amount_cents: -6000 },
			{ type: 'adjustment', amount_cents: 6000 }
		]));
		expect(r.balance).toBe(0);
	});

	it('changing their default rate later never changes past coaching pay', async () => {
		const r = await asUser(db, coach, async (db) => {
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]);
			await db.query(`update public.member_pricing set coaching_rate_cents = 9900 where member_id = $1`, [sam]);
			return balance(db, sam);
		});
		expect(r).toBe(-6000);
	});
});

describe('coaches and players are kept apart', () => {
	it('cannot make a booked player a coach of the same session', async () => {
		const err = await asUser(db, coach, async (db) => {
			await call(db, `select public.book_session($1, $2)`, [session2h, sam]);
			return fails(call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]));
		});
		expect(err).toMatch(/coach_is_playing/);
	});

	it('cannot book a coach as a player on the session they coach', async () => {
		const err = await asUser(db, coach, async (db) => {
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]);
			return fails(call(db, `select public.book_session($1, $2)`, [session2h, sam]));
		});
		expect(err).toMatch(/coach_is_coaching/);
	});
});

describe('who can see and do what', () => {
	it('members cannot add coaches', async () => {
		await expect(
			asUser(db, alice, (db) => db.query(`select public.add_session_coach($1, $2)`, [session2h, sam]))
		).rejects.toThrow(/only the coach/);
	});

	it('a member sees only their own coaching', async () => {
		await asUser(db, coach, async (db) => {
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, sam]);
			await call(db, `select public.add_session_coach($1, $2)`, [session2h, lee]);
			await db.exec('commit');
			await db.exec('begin');
		});
		const seen = await asUser(db, alice, (db) =>
			db.query<{ member_id: string }>(`select member_id from public.session_coaches`).then((r) => r.rows)
		);
		expect(seen).toEqual([{ member_id: sam }]);
	});
});
