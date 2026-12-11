import { describe, expect, it } from 'vitest';
import { CLUB_TIME_ZONE as TZ } from './club';
import { planAddToSession, planAttendance, planCancel, planExcuse, type MemberWeek } from './plans';
import type { BookingRef } from './bookings';

const at = (local: string) => new Date(`${local}:00+11:00`);
const M = 'm1';
const member = (over: Partial<MemberWeek> = {}): MemberWeek => ({
	memberId: M,
	pricing: { rate_cents: 2000, weekly_deal: false },
	weekBookings: [],
	appliedWeeks: new Set(),
	entries: [],
	...over
});
const booking = (over: Partial<BookingRef> = {}): BookingRef => ({
	id: 'b1',
	memberId: M,
	status: 'booked',
	sessionStartsAt: at('2027-01-06T18:00'),
	...over
});

describe('planAddToSession', () => {
	it('books and charges when there is room', () => {
		const post = planAddToSession({ bookingId: 'b1', sessionId: 's1', sessionStartsAt: at('2027-01-06T18:00'), full: false, member: member(), timeZone: TZ });
		expect(post.new_bookings).toEqual([{ id: 'b1', session_id: 's1', member_id: M, status: 'booked' }]);
		expect(post.ledger).toMatchObject([{ type: 'charge', amount_cents: 2000, booking_id: 'b1' }]);
	});
	it('waitlists for free when full', () => {
		const post = planAddToSession({ bookingId: 'b1', sessionId: 's1', sessionStartsAt: at('2027-01-06T18:00'), full: true, member: member(), timeZone: TZ });
		expect(post.new_bookings[0].status).toBe('waitlisted');
		expect(post.ledger).toEqual([]);
	});
	it('a Saturday already earned through the deal is not charged, and the week is recorded', () => {
		const weekBookings = ['04', '05', '06', '07'].map((d, i) => ({ id: `w${i}`, status: 'attended' as const, sessionStartsAt: at(`2027-01-${d}T18:00`) }));
		const post = planAddToSession({
			bookingId: 'sat',
			sessionId: 's6',
			sessionStartsAt: at('2027-01-09T09:00'),
			full: false,
			member: member({ pricing: { rate_cents: 2000, weekly_deal: true }, weekBookings }),
			timeZone: TZ
		});
		expect(post.ledger).toEqual([]);
		expect(post.deal_weeks).toEqual([{ member_id: M, week_start: '2027-01-04' }]);
	});
});

describe('planAttendance', () => {
	it('marking attended moves no money for an ordinary member', () => {
		const post = planAttendance({ booking: booking(), status: 'attended', member: member(), timeZone: TZ });
		expect(post.booking_updates).toEqual([{ id: 'b1', from_status: 'booked', status: 'attended' }]);
		expect(post.ledger).toEqual([]);
	});
	it('marking the same status again does nothing', () => {
		const post = planAttendance({ booking: booking({ status: 'attended' }), status: 'attended', member: member(), timeZone: TZ });
		expect(post.booking_updates).toEqual([]);
	});
	it('the 4th weekday attended credits the charged Saturday', () => {
		const weekBookings = [
			...['04', '05', '06'].map((d, i) => ({ id: `w${i}`, status: 'attended' as const, sessionStartsAt: at(`2027-01-${d}T18:00`) })),
			{ id: 'w3', status: 'booked' as const, sessionStartsAt: at('2027-01-07T18:00') },
			{ id: 'sat', status: 'booked' as const, sessionStartsAt: at('2027-01-09T09:00') }
		];
		const entries = [{ member_id: M, booking_id: 'sat', type: 'charge' as const, amount_cents: 2000 }];
		const post = planAttendance({
			booking: booking({ id: 'w3', sessionStartsAt: at('2027-01-07T18:00') }),
			status: 'attended',
			member: member({ pricing: { rate_cents: 2000, weekly_deal: true }, weekBookings, entries }),
			timeZone: TZ
		});
		expect(post.ledger).toMatchObject([{ type: 'credit', amount_cents: -2000, booking_id: 'sat' }]);
		expect(post.deal_weeks).toEqual([{ member_id: M, week_start: '2027-01-04' }]);
	});
	it('cannot mark a cancelled or excused booking', () => {
		for (const status of ['cancelled', 'late_cancelled', 'excused', 'waitlisted'] as const) {
			expect(() => planAttendance({ booking: booking({ status }), status: 'attended', member: member(), timeZone: TZ })).toThrow();
		}
	});
});

describe('planExcuse', () => {
	it('waives the charge and records the reason', () => {
		const entries = [{ member_id: M, booking_id: 'b1', type: 'charge' as const, amount_cents: 2000 }];
		const post = planExcuse({ booking: booking({ status: 'no_show' }), reason: ' Sick ', entries });
		expect(post.booking_updates).toEqual([{ id: 'b1', from_status: 'no_show', status: 'excused', excuse_reason: 'Sick' }]);
		expect(post.ledger).toMatchObject([{ type: 'adjustment', amount_cents: -2000 }]);
	});
});

describe('planCancel', () => {
	const entries = [{ member_id: M, booking_id: 'b1', type: 'charge' as const, amount_cents: 2000 }];
	const next = { bookingId: 'w1', member: member({ memberId: 'm2', pricing: { rate_cents: 1500, weekly_deal: false } }) };

	it('early cancel reverses the charge and promotes the next person, charging them', () => {
		const r = planCancel({ booking: booking(), now: at('2027-01-04T18:00'), entries, nextOnWaitlist: next, timeZone: TZ });
		expect(r.status).toBe('cancelled');
		expect(r.promoted).toBe(true);
		expect(r.post.booking_updates.map((u) => [u.id, u.status])).toEqual([
			['b1', 'cancelled'],
			['w1', 'booked']
		]);
		expect(r.post.ledger.map((e) => [e.member_id, e.type, e.amount_cents])).toEqual([
			[M, 'adjustment', -2000],
			['m2', 'charge', 1500]
		]);
	});
	it('late cancel keeps the charge but still frees the spot', () => {
		const r = planCancel({ booking: booking(), now: at('2027-01-06T17:00'), entries, nextOnWaitlist: next, timeZone: TZ });
		expect(r.status).toBe('late_cancelled');
		expect(r.post.ledger.map((e) => [e.member_id, e.amount_cents])).toEqual([['m2', 1500]]);
	});
	it('nobody is promoted once the session has started, or when a waitlisted person leaves', () => {
		expect(planCancel({ booking: booking(), now: at('2027-01-06T18:30'), entries, nextOnWaitlist: next, timeZone: TZ }).promoted).toBe(false);
		expect(planCancel({ booking: booking({ status: 'waitlisted' }), now: at('2027-01-04T18:00'), entries: [], nextOnWaitlist: next, timeZone: TZ }).promoted).toBe(false);
	});
});
