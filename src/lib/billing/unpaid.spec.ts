import { describe, expect, it } from 'vitest';
import { balanceCents } from './ledger';
import { unpaidSessions, type UnpaidEntry } from './unpaid';

let n = 0;
const at = (day: number) => `2027-01-${String(day).padStart(2, '0')}T08:00:00Z`;
const charge = (booking: string, day: number, cents: number): UnpaidEntry => ({
	booking_id: booking,
	amount_cents: cents,
	created_at: at(day),
	session_starts_at: at(day),
	session_label: `Session ${booking}`
});
const pay = (cents: number, day = 28): UnpaidEntry => ({ booking_id: null, amount_cents: -cents, created_at: `${at(day)}${n++}` });

describe('unpaid sessions', () => {
	it('nothing paid: every session is unpaid', () => {
		const r = unpaidSessions([charge('a', 1, 2000), charge('b', 2, 2000), charge('c', 3, 2000)]);
		expect(r.sessions).toBe(3);
		expect(r.total_cents).toBe(6000);
	});

	it('a lump-sum payment pays off the oldest sessions first', () => {
		const r = unpaidSessions([charge('a', 1, 2000), charge('b', 2, 2000), charge('c', 3, 2000), pay(4000)]);
		expect(r.items.map((i) => [i.key, i.owing_cents])).toEqual([['c', 2000]]);
		expect(r.sessions).toBe(1);
	});

	it('a partial payment leaves one session partly paid', () => {
		const r = unpaidSessions([charge('a', 1, 2000), charge('b', 2, 2000), pay(3000)]);
		expect(r.items).toEqual([expect.objectContaining({ key: 'b', cost_cents: 2000, owing_cents: 1000 })]);
		expect(r.total_cents).toBe(1000);
	});

	it('sessions are ordered by when they happened, not when they were booked', () => {
		const late = { ...charge('later', 9, 2000), created_at: at(1) }; // booked early for day 9
		const r = unpaidSessions([late, charge('soon', 3, 2000), pay(2000)]);
		expect(r.items.map((i) => i.key)).toEqual(['later']);
	});

	it('a cancelled-and-reversed session is not owed', () => {
		const r = unpaidSessions([charge('a', 1, 2000), { booking_id: 'a', amount_cents: -2000, created_at: at(2) }, charge('b', 3, 2000)]);
		expect(r.items.map((i) => i.key)).toEqual(['b']);
	});

	it('coaching pay and food credits count like payments', () => {
		const r = unpaidSessions([charge('a', 1, 5000), charge('b', 2, 5000), pay(6000, 3), pay(1667, 4)]);
		expect(r.items).toEqual([expect.objectContaining({ key: 'b', owing_cents: 2333 })]);
	});

	it('in credit: nothing unpaid', () => {
		const r = unpaidSessions([charge('a', 1, 2000), pay(5000)]);
		expect(r).toEqual({ items: [], sessions: 0, total_cents: 0 });
	});

	it('a charge not tied to a session is listed but not counted as a session', () => {
		const r = unpaidSessions([
			charge('a', 1, 2000),
			{ booking_id: null, amount_cents: 500, created_at: at(2), note: 'Shuttles' }
		]);
		expect(r.sessions).toBe(1);
		expect(r.items.map((i) => [i.label, i.owing_cents])).toEqual([
			['Session a', 2000],
			['Shuttles', 500]
		]);
	});

	it('always adds up to exactly what they owe', () => {
		const entries = [charge('a', 1, 1999), charge('b', 2, 2501), charge('c', 5, 5000), pay(3333), pay(1), charge('d', 7, 4000)];
		expect(unpaidSessions(entries).total_cents).toBe(Math.max(0, balanceCents(entries)));
	});
});
