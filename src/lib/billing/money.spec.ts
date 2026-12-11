import { describe, expect, it } from 'vitest';
import { formatCents, parseDollarsToCents } from './money';
import { sessionPriceCents, NO_DISCOUNT } from './pricing';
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
	const base = { rate_cents: 2000, weekly_deal: false, ...NO_DISCOUNT };
	it('uses the member rate', () => expect(sessionPriceCents(base)).toBe(2000));
	it('applies a fixed discount, never below zero', () => {
		expect(sessionPriceCents({ ...base, discount_cents: 500, discount_reason: 'x' })).toBe(1500);
		expect(sessionPriceCents({ ...base, discount_cents: 5000, discount_reason: 'x' })).toBe(0);
	});
	it('applies a percentage discount rounded to the nearest cent', () => {
		expect(sessionPriceCents({ ...base, discount_percent: 20, discount_reason: 'x' })).toBe(1600);
		// 15% of $19.99 is $2.9985 -> $3.00 off
		expect(sessionPriceCents({ ...base, rate_cents: 1999, discount_percent: 15, discount_reason: 'x' })).toBe(1699);
		// 50% of $0.25 is 12.5c -> 13c off (half a cent goes to the member)
		expect(sessionPriceCents({ ...base, rate_cents: 25, discount_percent: 50, discount_reason: 'x' })).toBe(12);
	});
	it('rejects bad pricing', () => {
		expect(() => sessionPriceCents({ ...base, rate_cents: 20.5 })).toThrow();
		expect(() => sessionPriceCents({ ...base, discount_percent: 101 })).toThrow();
		expect(() => sessionPriceCents({ ...base, discount_cents: 100, discount_percent: 10 })).toThrow();
	});
});

describe('week helpers', () => {
	// 9am Saturday 9 Jan 2027 in Sydney is still Friday 8 Jan in UTC.
	const saturdayMorning = new Date('2027-01-09T09:00:00+11:00');
	it('uses the club time zone, not UTC', () => {
		expect(isoWeekday(saturdayMorning, 'UTC')).toBe(5);
		expect(isoWeekday(saturdayMorning, 'Australia/Sydney')).toBe(6);
	});
	it('finds the local Monday', () => {
		expect(weekStart(saturdayMorning, 'Australia/Sydney')).toBe('2027-01-04');
		expect(weekStart(new Date('2027-01-04T00:30:00+11:00'), 'Australia/Sydney')).toBe('2027-01-04');
		expect(weekStart(new Date('2027-01-10T23:30:00+11:00'), 'Australia/Sydney')).toBe('2027-01-04');
	});
});
