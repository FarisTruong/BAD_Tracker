import { describe, expect, it } from 'vitest';
import { CLUB_TIME_ZONE as TZ } from './club';
import { planAttendance, planExcuse, type MemberWeek } from './plans';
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
