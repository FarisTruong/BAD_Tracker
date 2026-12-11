import { assertCents, type Cents } from './money';

/** Mirrors the `member_pricing` table. */
export interface MemberPricing {
	rate_cents: Cents;
	discount_cents: Cents;
	discount_percent: number;
	discount_reason: string | null;
	weekly_deal: boolean;
}

export const NO_DISCOUNT = { discount_cents: 0, discount_percent: 0, discount_reason: null } as const;

/**
 * What one session costs this member right now: their own rate minus their discount.
 * A percentage discount is rounded to the nearest cent (half a cent rounds in the member's favour).
 * The result is copied into the charge when a spot is confirmed, so later pricing edits never touch it.
 */
export function sessionPriceCents(p: MemberPricing): Cents {
	assertCents(p.rate_cents, 'rate_cents');
	assertCents(p.discount_cents, 'discount_cents');
	if (p.rate_cents < 0 || p.discount_cents < 0) throw new Error('rate and discount cannot be negative');
	if (!Number.isInteger(p.discount_percent) || p.discount_percent < 0 || p.discount_percent > 100) {
		throw new Error('discount_percent must be a whole number from 0 to 100');
	}
	if (p.discount_cents > 0 && p.discount_percent > 0) {
		throw new Error('use either a fixed discount or a percentage, not both');
	}

	if (p.discount_percent > 0) {
		// Integer maths: discount = round(rate * percent / 100), halves rounded up.
		const discount = Math.floor((p.rate_cents * p.discount_percent + 50) / 100);
		return p.rate_cents - discount;
	}
	return Math.max(0, p.rate_cents - p.discount_cents);
}
