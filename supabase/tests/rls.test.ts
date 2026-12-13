import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb } from './pglite-supabase';

const COACH = '00000000-0000-0000-0000-00000000c0ac';
const ALICE = '00000000-0000-0000-0000-0000000a11ce';
const BOB = '00000000-0000-0000-0000-000000000b0b';
const CAROL = '00000000-0000-0000-0000-0000000ca201'; // signed up, not linked to a member yet

let db: PGlite;
let aliceMember: string;
let bobMember: string;
let danMember: string; // no login at all
let sessionId: string;

const coach = { role: 'authenticated', userId: COACH } as const;
const alice = { role: 'authenticated', userId: ALICE } as const;
const carol = { role: 'authenticated', userId: CAROL } as const;
const anon = { role: 'anon' } as const;

async function rows<T>(db: PGlite, sql: string, params: unknown[] = []) {
	return (await db.query<T>(sql, params)).rows;
}

beforeAll(async () => {
	db = await createTestDb();
	await db.query(
		`insert into auth.users (id, email, raw_user_meta_data) values
		 ($1, 'coach@example.test', '{"full_name":"Coach"}'),
		 ($2, 'alice@example.test', '{"full_name":"Alice"}'),
		 ($3, 'bob@example.test',   '{}'),
		 ($4, 'carol@example.test', '{}')`,
		[COACH, ALICE, BOB, CAROL]
	);
	await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [COACH]);

	const m = await rows<{ id: string; full_name: string }>(
		db,
		`insert into public.members (user_id, full_name) values
		 ($1, 'Alice'), ($2, 'Bob'), (null, 'Dan')
		 returning id, full_name`,
		[ALICE, BOB]
	);
	aliceMember = m.find((r) => r.full_name === 'Alice')!.id;
	bobMember = m.find((r) => r.full_name === 'Bob')!.id;
	danMember = m.find((r) => r.full_name === 'Dan')!.id;

	await db.query(
		`insert into public.member_pricing (member_id, rate_cents) values ($1, 2000), ($2, 1500), ($3, 1800)`,
		[aliceMember, bobMember, danMember]
	);
	await db.query(
		`insert into public.ledger_entries (member_id, type, amount_cents, payment_method, created_by) values
		 ($1, 'charge', 2000, null, $4),
		 ($1, 'payment', -1000, 'cash', $4),
		 ($2, 'charge', 1500, null, $4),
		 ($2, 'charge', 1500, null, $4),
		 ($3, 'charge', 1800, null, $4)`,
		[aliceMember, bobMember, danMember, COACH]
	);
	sessionId = (
		await rows<{ id: string }>(
			db,
			`insert into public.sessions (starts_at, ends_at, capacity)
			 values (now() + interval '1 day', now() + interval '1 day 2 hours', 8) returning id`
		)
	)[0].id;
});

describe('sign-up', () => {
	it('creates a member-role profile for every new auth user', async () => {
		const p = await rows<{ role: string; full_name: string | null }>(
			db,
			`select role, full_name from public.profiles where user_id = $1`,
			[ALICE]
		);
		expect(p).toEqual([{ role: 'member', full_name: 'Alice' }]);
	});
});

describe('a member can only see their own data', () => {
	it('sees only their own ledger entries', async () => {
		const r = await asUser(db, alice, (db) =>
			rows<{ member_id: string }>(db, `select member_id from public.ledger_entries`)
		);
		expect(r).toHaveLength(2);
		expect(r.every((e) => e.member_id === aliceMember)).toBe(true);
	});

	it("cannot read another member's ledger even by asking for it directly", async () => {
		const r = await asUser(db, alice, (db) =>
			rows(db, `select * from public.ledger_entries where member_id = $1`, [bobMember])
		);
		expect(r).toEqual([]);
	});

	it("cannot see another member's balance", async () => {
		const r = await asUser(db, alice, (db) =>
			rows<{ member_id: string; balance_cents: string }>(
				db,
				`select member_id, balance_cents::text from public.member_balances`
			)
		);
		expect(r).toEqual([{ member_id: aliceMember, balance_cents: '1000' }]);
	});

	it('cannot see other members, their pricing, bookings or profiles', async () => {
		const r = await asUser(db, alice, async (db) => ({
			members: await rows<{ id: string }>(db, `select id from public.members`),
			pricing: await rows<{ member_id: string }>(db, `select member_id from public.member_pricing`),
			profiles: await rows<{ user_id: string }>(db, `select user_id from public.profiles`)
		}));
		expect(r.members.map((x) => x.id)).toEqual([aliceMember]);
		expect(r.pricing.map((x) => x.member_id)).toEqual([aliceMember]);
		expect(r.profiles.map((x) => x.user_id)).toEqual([ALICE]);
	});

	it('an unlinked sign-up sees no member data at all', async () => {
		const r = await asUser(db, carol, async (db) => ({
			members: await rows(db, `select * from public.members`),
			ledger: await rows(db, `select * from public.ledger_entries`),
			balances: await rows(db, `select * from public.member_balances`)
		}));
		expect(r).toEqual({ members: [], ledger: [], balances: [] });
	});
});

describe('spots left on a session', () => {
	it("a member sees how many spots are taken, but not who took them", async () => {
		await db.query(
			`insert into public.bookings (session_id, member_id, status, waitlist_position)
			 values ($1, $2, 'booked', null), ($1, $3, 'waitlisted', 1)`,
			[sessionId, bobMember, danMember]
		);
		const r = await asUser(db, alice, async (db) => ({
			spots: await rows<{ session_id: string; taken: number; waiting: number }>(
				db,
				`select * from public.session_spots(now(), now() + interval '7 days')`
			),
			bookings: await rows(db, `select * from public.bookings`)
		}));
		expect(r.spots).toEqual([{ session_id: sessionId, taken: 1, waiting: 1 }]);
		expect(r.bookings).toEqual([]);
	});
	it('anonymous visitors cannot call it', async () => {
		await expect(
			asUser(db, anon, (db) => db.query(`select * from public.session_spots(now(), now() + interval '1 day')`))
		).rejects.toThrow(/permission denied/);
	});
});

describe('a member cannot write money, attendance or roles', () => {
	it('cannot post a ledger entry', async () => {
		await expect(
			asUser(db, alice, (db) =>
				db.query(
					`insert into public.ledger_entries (member_id, type, amount_cents) values ($1, 'credit', -5000)`,
					[aliceMember]
				)
			)
		).rejects.toThrow(/row-level security/);
	});

	it('cannot promote themselves to coach', async () => {
		const r = await asUser(db, alice, async (db) => {
			await db.query(`update public.profiles set role = 'coach' where user_id = $1`, [ALICE]);
			return rows<{ is_coach: boolean }>(db, `select public.is_coach() as is_coach`);
		});
		expect(r).toEqual([{ is_coach: false }]);
	});

	it('cannot link themselves to someone else’s member record', async () => {
		const r = await asUser(db, carol, (db) =>
			db.query(`update public.members set user_id = $1 where id = $2`, [CAROL, danMember])
		);
		expect(r.affectedRows).toBe(0);
	});

	it('cannot create bookings directly', async () => {
		await expect(
			asUser(db, alice, (db) =>
				db.query(
					`insert into public.bookings (session_id, member_id, status) values ($1, $2, 'booked')`,
					[sessionId, aliceMember]
				)
			)
		).rejects.toThrow(/row-level security/);
	});

	it('cannot truncate tables', async () => {
		await expect(
			asUser(db, alice, (db) => db.exec(`truncate public.bookings`))
		).rejects.toThrow(/permission denied/);
	});
});

describe('anonymous visitors', () => {
	it('cannot read any table', async () => {
		for (const table of ['members', 'ledger_entries', 'sessions', 'squads', 'profiles']) {
			await expect(
				asUser(db, anon, (db) => db.query(`select * from public.${table}`))
			).rejects.toThrow(/permission denied/);
		}
	});
});

describe('the coach', () => {
	it('sees everyone, including members without a login', async () => {
		const r = await asUser(db, coach, (db) =>
			rows<{ full_name: string; balance_cents: string }>(
				db,
				`select full_name, balance_cents::text from public.member_balances order by full_name`
			)
		);
		expect(r).toEqual([
			{ full_name: 'Alice', balance_cents: '1000' },
			{ full_name: 'Bob', balance_cents: '3000' },
			{ full_name: 'Dan', balance_cents: '1800' }
		]);
	});

	it('can record a payment, stamped with who recorded it', async () => {
		const r = await asUser(db, coach, (db) =>
			rows<{ created_by: string }>(
				db,
				`insert into public.ledger_entries (member_id, type, amount_cents, payment_method)
				 values ($1, 'payment', -3000, 'transfer') returning created_by`,
				[bobMember]
			)
		);
		expect(r).toEqual([{ created_by: COACH }]);
	});

	it('can link a sign-up to an existing member record', async () => {
		const r = await asUser(db, coach, (db) =>
			db.query(`update public.members set user_id = $1 where id = $2`, [CAROL, danMember])
		);
		expect(r.affectedRows).toBe(1);
	});

	it('cannot edit or delete ledger entries (corrections are adjustments)', async () => {
		// RLS: no update/delete policy exists, so nothing matches.
		const r = await asUser(db, coach, async (db) => ({
			updated: (await db.query(`update public.ledger_entries set amount_cents = 1`)).affectedRows,
			deleted: (await db.query(`delete from public.ledger_entries`)).affectedRows
		}));
		expect(r).toEqual({ updated: 0, deleted: 0 });
		// Trigger: even the database owner (which bypasses RLS) is blocked.
		await expect(db.query(`update public.ledger_entries set note = 'x'`)).rejects.toThrow(
			/post an adjustment/
		);
		await expect(db.query(`delete from public.ledger_entries`)).rejects.toThrow(/post an adjustment/);
		await expect(db.query(`truncate public.ledger_entries cascade`)).rejects.toThrow(
			/post an adjustment/
		);
	});
});

describe('ledger constraints', () => {
	const bad: Array<[string, string, number, string | null]> = [
		['negative charge', 'charge', -100, null],
		['positive payment', 'payment', 100, 'cash'],
		['payment without method', 'payment', -100, null],
		['positive credit', 'credit', 100, null],
		['zero adjustment', 'adjustment', 0, null],
		['method on a charge', 'charge', 100, 'cash']
	];
	for (const [label, type, amount, method] of bad) {
		it(`rejects ${label}`, async () => {
			await expect(
				asUser(db, coach, (db) =>
					db.query(
						`insert into public.ledger_entries (member_id, type, amount_cents, payment_method)
						 values ($1, $2, $3, $4)`,
						[aliceMember, type, amount, method]
					)
				)
			).rejects.toThrow(/violates check constraint/);
		});
	}

});
