// One test (or group) per pricing rule listed in CLAUDE.md.
import { beforeEach, describe, expect, it } from 'vitest';
import {
	balanceCents,
	credit,
	CLUB_TIME_ZONE,
	onCancelled,
	onExcused,
	onNoShow,
	onSpotConfirmed,
	onWaitlisted,
	payment,
	saturdayIsFree,
	weeklyDealOnAttendance,
	type BookingStatus,
	type LedgerEntryDraft,
	type MemberPricing,
	type WeekBooking
} from './index';

const TZ = CLUB_TIME_ZONE;
const WEEK = '2027-01-04'; // Monday
const M = 'member-1';
const at = (local: string) => new Date(`${local}:00+11:00`); // Melbourne summer time (AEDT)

const standard: MemberPricing = { rate_cents: 2000, weekly_deal: false };
const onDeal: MemberPricing = { ...standard, weekly_deal: true };

let ledger: LedgerEntryDraft[];
const post = (entries: LedgerEntryDraft[] | LedgerEntryDraft | null) => {
	if (entries) ledger.push(...(Array.isArray(entries) ? entries : [entries]));
};
const balance = () => balanceCents(ledger);

beforeEach(() => {
	ledger = [];
});

/** Book and charge a session, returning the booking. */
function book(id: string, startsAt: Date, pricing: MemberPricing = standard) {
	post(onSpotConfirmed({ id, memberId: M }, pricing, ledger));
	return { id, memberId: M, status: 'booked' as BookingStatus, sessionStartsAt: startsAt };
}

describe('standard member', () => {
	it('one session is charged at their rate', () => {
		book('b1', at('2027-01-04T18:00'));
		expect(ledger).toEqual([
			{ member_id: M, booking_id: 'b1', type: 'charge', amount_cents: 2000, payment_method: null, note: null }
		]);
		expect(balance()).toBe(2000);
	});
});

describe('members pay their own rate', () => {
	it('two members at different rates are charged differently', () => {
		book('b1', at('2027-01-04T18:00'), { rate_cents: 2000, weekly_deal: false });
		post(onSpotConfirmed({ id: 'b2', memberId: 'member-2' }, { rate_cents: 1500, weekly_deal: false }, ledger));
		expect(ledger.map((e) => [e.member_id, e.amount_cents])).toEqual([
			[M, 2000],
			['member-2', 1500]
		]);
	});
});

describe('4-for-5 weekly deal', () => {
	const weekdays = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07'].map((d, i) => ({
		id: `wd${i + 1}`,
		startsAt: at(`${d}T18:00`)
	}));
	const saturday = { id: 'sat', startsAt: at('2027-01-09T09:00') };

	let bookings: WeekBooking[];
	let applied: Set<string>;
	const ctx = (pricing: MemberPricing) => ({ memberId: M, pricing, weekBookings: bookings, appliedWeeks: applied, timeZone: TZ });

	/** Mark a booking's attendance, then run the deal check exactly as the attendance screen will. */
	function mark(id: string, status: BookingStatus, pricing: MemberPricing) {
		bookings = bookings.map((b) => (b.id === id ? { ...b, status } : b));
		const result = weeklyDealOnAttendance(ctx(pricing), WEEK, ledger);
		if (result.kind === 'credit') {
			post(result.entry);
			applied.add(result.weekStart);
		}
		return result;
	}

	function bookWeek(pricing: MemberPricing, withSaturday = true) {
		bookings = [];
		applied = new Set();
		for (const s of [...weekdays, ...(withSaturday ? [saturday] : [])]) {
			book(s.id, s.startsAt, pricing);
			bookings.push({ id: s.id, status: 'booked', sessionStartsAt: s.startsAt });
		}
	}

	it('attends Mon to Thu (all 4 weekday sessions): Saturday is free', () => {
		bookWeek(onDeal);
		expect(balance()).toBe(5 * 2000);
		for (const w of weekdays.slice(0, 3)) expect(mark(w.id, 'attended', onDeal).kind).toBe('none');
		const result = mark('wd4', 'attended', onDeal);
		expect(result.kind).toBe('credit');
		expect(ledger.at(-1)).toMatchObject({ type: 'credit', booking_id: 'sat', amount_cents: -2000 });
		expect(balance()).toBe(4 * 2000);
	});

	it('Saturday booked after the deal is earned is simply not charged', () => {
		bookWeek(onDeal, false);
		for (const w of weekdays.slice(0, 3)) mark(w.id, 'attended', onDeal);
		expect(mark('wd4', 'attended', onDeal)).toEqual({ kind: 'none', reason: 'no_saturday_charge' });
		const free = saturdayIsFree(ctx(onDeal), saturday.startsAt);
		expect(free).toEqual({ free: true, weekStart: WEEK });
		expect(balance()).toBe(4 * 2000);
	});

	it('attends only 3 weekday sessions: Saturday is charged', () => {
		bookWeek(onDeal);
		mark('wd1', 'attended', onDeal);
		mark('wd2', 'attended', onDeal);
		mark('wd3', 'attended', onDeal);
		expect(mark('wd4', 'no_show', onDeal)).toEqual({ kind: 'none', reason: 'not_enough_weekdays' });
		expect(saturdayIsFree(ctx(onDeal), saturday.startsAt)).toEqual({ free: false });
		expect(balance()).toBe(5 * 2000);
	});

	it('an excused weekday does not count as attended', () => {
		bookWeek(onDeal);
		for (const w of weekdays.slice(0, 3)) mark(w.id, 'attended', onDeal);
		expect(mark('wd4', 'excused', onDeal).kind).toBe('none');
	});

	it('attendance marked twice or edited: the deal is applied only once', () => {
		bookWeek(onDeal);
		for (const w of weekdays) mark(w.id, 'attended', onDeal);
		mark('wd4', 'attended', onDeal); // marked again
		mark('wd4', 'no_show', onDeal); // edited...
		mark('wd4', 'attended', onDeal); // ...and back
		expect(ledger.filter((e) => e.type === 'credit')).toHaveLength(1);
		expect(saturdayIsFree(ctx(onDeal), saturday.startsAt)).toEqual({ free: false });

		// Even if the weekly_deal_applied record were missing, the Saturday has nothing left to credit.
		applied.clear();
		expect(mark('wd4', 'attended', onDeal)).toEqual({ kind: 'none', reason: 'no_saturday_charge' });
		expect(balance()).toBe(4 * 2000);
	});

	it('cancelling the free Saturday early does not refund it a second time', () => {
		bookWeek(onDeal);
		for (const w of weekdays) mark(w.id, 'attended', onDeal);
		const sat = { id: 'sat', memberId: M, status: 'booked' as const, sessionStartsAt: saturday.startsAt };
		const result = onCancelled(sat, at('2027-01-07T20:00'), ledger);
		expect(result).toEqual({ status: 'cancelled', entries: [] });
		expect(balance()).toBe(4 * 2000);
	});

	it('member without the deal attends all 5: all 5 charged', () => {
		bookWeek(standard);
		for (const w of weekdays) expect(mark(w.id, 'attended', standard)).toEqual({ kind: 'none', reason: 'not_on_deal' });
		mark('sat', 'attended', standard);
		expect(saturdayIsFree(ctx(standard), saturday.startsAt)).toEqual({ free: false });
		expect(balance()).toBe(5 * 2000);
	});
});

describe('credits: coaching pay and food bought for the coach', () => {
	it('coaching pay is a credit that offsets charges', () => {
		book('b1', at('2027-01-04T18:00'));
		book('b2', at('2027-01-05T18:00'));
		book('b3', at('2027-01-06T18:00'));
		post(credit({ memberId: M, amountCents: 4000, note: 'Coaching juniors, 2 sessions' }));
		expect(ledger.at(-1)).toMatchObject({ type: 'credit', amount_cents: -4000, booking_id: null });
		expect(balance()).toBe(2000);
	});
	it('buying food for the coach comes off the buyer\'s balance', () => {
		book('b1', at('2027-01-04T18:00'));
		post(credit({ memberId: M, amountCents: 1667, note: 'Bought food for coach' }));
		expect(ledger.at(-1)).toMatchObject({ member_id: M, type: 'credit', amount_cents: -1667 });
		expect(balance()).toBe(333);
	});
	it('a credit needs a note and a positive amount', () => {
		expect(() => credit({ memberId: M, amountCents: 4000, note: ' ' })).toThrow();
		expect(() => credit({ memberId: M, amountCents: 0, note: 'x' })).toThrow();
	});
});

describe('payments', () => {
	it('a lump-sum cash payment covers several sessions', () => {
		for (let i = 1; i <= 4; i++) book(`b${i}`, at(`2027-01-0${3 + i}T18:00`));
		post(payment({ memberId: M, amountCents: 8000, method: 'cash', note: 'Cash for last 4 sessions' }));
		expect(ledger.at(-1)).toMatchObject({ type: 'payment', amount_cents: -8000, payment_method: 'cash', booking_id: null });
		expect(balance()).toBe(0);
	});
	it('a partial payment leaves the rest owing', () => {
		for (let i = 1; i <= 3; i++) book(`b${i}`, at(`2027-01-0${3 + i}T18:00`));
		post(payment({ memberId: M, amountCents: 2500, method: 'transfer' }));
		expect(balance()).toBe(3500);
	});
	it('overpaying leaves the member in credit', () => {
		book('b1', at('2027-01-04T18:00'));
		post(payment({ memberId: M, amountCents: 5000, method: 'cash' }));
		expect(balance()).toBe(-3000);
	});
	it('rejects zero, negative and fractional payments', () => {
		for (const amountCents of [0, -100, 10.5]) expect(() => payment({ memberId: M, amountCents, method: 'cash' })).toThrow();
	});
});

describe('cancellations', () => {
	const startsAt = at('2027-01-08T18:00');

	it('cancel 48 hours before: charge reversed', () => {
		const b = book('b1', startsAt);
		const result = onCancelled(b, at('2027-01-06T18:00'), ledger);
		expect(result.status).toBe('cancelled');
		expect(result.entries).toEqual([
			{ member_id: M, booking_id: 'b1', type: 'adjustment', amount_cents: -2000, payment_method: null, note: 'Cancelled more than 24 hours before the session' }
		]);
		post(result.entries);
		expect(balance()).toBe(0);
		expect(ledger).toHaveLength(2); // the original charge is kept, not deleted
	});

	it('cancel 2 hours before: still charged', () => {
		const b = book('b1', startsAt);
		expect(onCancelled(b, at('2027-01-08T16:00'), ledger)).toEqual({ status: 'late_cancelled', entries: [] });
		expect(balance()).toBe(2000);
	});

	it('exactly 24 hours before counts as late', () => {
		const b = book('b1', startsAt);
		expect(onCancelled(b, at('2027-01-07T18:00'), ledger).status).toBe('late_cancelled');
		expect(onCancelled(b, new Date(at('2027-01-07T18:00').getTime() - 1), ledger).status).toBe('cancelled');
	});

	it('a booking that is already cancelled or attended cannot be cancelled again', () => {
		const b = book('b1', startsAt);
		expect(() => onCancelled({ ...b, status: 'cancelled' }, at('2027-01-01T18:00'), ledger)).toThrow();
		expect(() => onCancelled({ ...b, status: 'attended' }, at('2027-01-01T18:00'), ledger)).toThrow();
	});
});

describe('no-shows', () => {
	it('a no-show is charged', () => {
		book('b1', at('2027-01-04T18:00'));
		post(onNoShow());
		expect(balance()).toBe(2000);
	});
	it('an excused no-show has its charge waived, with the reason recorded', () => {
		const b = book('b1', at('2027-01-04T18:00'));
		post(onExcused({ ...b, status: 'no_show' }, 'Hospital emergency', ledger));
		expect(ledger.at(-1)).toMatchObject({ type: 'adjustment', amount_cents: -2000, note: 'Excused: Hospital emergency' });
		expect(balance()).toBe(0);
		// waiving again finds nothing left to waive
		expect(onExcused({ ...b, status: 'no_show' }, 'again', ledger)).toEqual([]);
	});
	it('excusing needs a reason and a no-show', () => {
		const b = book('b1', at('2027-01-04T18:00'));
		expect(() => onExcused({ ...b, status: 'no_show' }, '  ', ledger)).toThrow();
		expect(() => onExcused({ ...b, status: 'attended' }, 'sick', ledger)).toThrow();
	});
});

describe('waitlist', () => {
	it('waitlisted and never promoted: never charged', () => {
		post(onWaitlisted());
		const b = { id: 'w1', memberId: M, status: 'waitlisted' as const, sessionStartsAt: at('2027-01-04T18:00') };
		// leaving the waitlist, even at the last minute, is free
		const result = onCancelled(b, at('2027-01-04T17:00'), ledger);
		expect(result).toEqual({ status: 'cancelled', entries: [] });
		expect(balance()).toBe(0);
	});
	it('waitlisted then promoted: charged once, at the rate when promoted', () => {
		post(onWaitlisted());
		const rateAtPromotion = { ...standard, rate_cents: 2200 };
		post(onSpotConfirmed({ id: 'w1', memberId: M }, rateAtPromotion, ledger));
		post(onSpotConfirmed({ id: 'w1', memberId: M }, rateAtPromotion, ledger)); // promoted twice by mistake
		expect(ledger).toHaveLength(1);
		expect(balance()).toBe(2200);
	});
});

describe('rate changes', () => {
	it('changing a rate after bookings were made leaves old charges unchanged', () => {
		let pricing = { ...standard };
		book('b1', at('2027-01-04T18:00'), pricing);
		book('b2', at('2027-01-05T18:00'), pricing);
		pricing = { ...pricing, rate_cents: 2500 };
		book('b3', at('2027-01-06T18:00'), pricing);
		expect(ledger.map((e) => e.amount_cents)).toEqual([2000, 2000, 2500]);
		expect(balance()).toBe(6500);
	});
});
