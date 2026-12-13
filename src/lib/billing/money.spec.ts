import { describe, expect, it } from 'vitest';
import { formatCents, parseDollarsToCents } from './money';
import { sessionPriceCents } from './pricing';
import { CLUB_TIME_ZONE } from './club';
import { isoWeekday, weekStart } from './week';

describe('formatCents', () => {
	it('formats without floating point errors', () => {
		expect(formatCents(0)).toBe('$0.00');
		expect(formatCents(5)).toBe('$0.05');
		expect(formatCents(1250)).toBe('$12.50');
		expect(formatCents(-300)).toBe('-$3.00');
		expect(formatCents(123456789)).toBe('$1,234,567.89');
	});
	it('refuses fractional cents', () => expect(() => formatCents(10.5)).toThrow());
});

describe('parseDollarsToCents', () => {
	it('parses typed amounts exactly', () => {
		expect(parseDollarsToCents('12')).toBe(1200);
		expect(parseDollarsToCents('12.5')).toBe(1250);
		expect(parseDollarsToCents('$1,200.05')).toBe(120005);
		expect(parseDollarsToCents('0.1')).toBe(10);
		expect(parseDollarsToCents(' 19.99 ')).toBe(1999);
	});
	it('rejects anything else', () => {
		for (const bad of ['', 'abc', '-5', '1.234', '1.2.3', '$']) expect(parseDollarsToCents(bad)).toBeNull();
	});
});

describe('sessionPriceCents', () => {
	it('is the member rate', () => expect(sessionPriceCents({ rate_cents: 2000, weekly_deal: false })).toBe(2000));
	it('is the session price for everyone when the session has one', () => {
		expect(sessionPriceCents({ rate_cents: 2000, weekly_deal: false }, 5000)).toBe(5000);
		expect(sessionPriceCents({ rate_cents: 4000, weekly_deal: false }, 5000)).toBe(5000);
		expect(sessionPriceCents({ rate_cents: 4000, weekly_deal: false }, 0)).toBe(0);
	});
	it('rejects bad rates', () => {
		expect(() => sessionPriceCents({ rate_cents: 20.5, weekly_deal: false })).toThrow();
		expect(() => sessionPriceCents({ rate_cents: -1, weekly_deal: false })).toThrow();
	});
});

describe('week helpers', () => {
	// 9am Saturday 9 Jan 2027 in Melbourne is still Friday 8 Jan in UTC.
	const saturdayMorning = new Date('2027-01-09T09:00:00+11:00');
	it('uses the club time zone, not UTC', () => {
		expect(isoWeekday(saturdayMorning, 'UTC')).toBe(5);
		expect(isoWeekday(saturdayMorning, CLUB_TIME_ZONE)).toBe(6);
	});
	it('finds the local Monday', () => {
		expect(weekStart(saturdayMorning, CLUB_TIME_ZONE)).toBe('2027-01-04');
		expect(weekStart(new Date('2027-01-04T00:30:00+11:00'), CLUB_TIME_ZONE)).toBe('2027-01-04');
		expect(weekStart(new Date('2027-01-10T23:30:00+11:00'), CLUB_TIME_ZONE)).toBe('2027-01-04');
	});
});
