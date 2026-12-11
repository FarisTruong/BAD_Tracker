import { assertCents, type Cents } from './money';

/** Mirrors the `member_pricing` table. */
export interface MemberPricing {
	/** This member's own price per session. There are no standing discounts: a lower price is a lower rate. */
	rate_cents: Cents;
	/** On the 4-for-5 deal (off by default, set per member by the coach). */
	weekly_deal: boolean;
}

/**
 * What one session costs this member right now. The result is copied into the charge when a spot
 * is confirmed, so later rate changes never touch past charges.
 */
export function sessionPriceCents(p: MemberPricing): Cents {
	assertCents(p.rate_cents, 'rate_cents');
	if (p.rate_cents < 0) throw new Error('rate cannot be negative');
	return p.rate_cents;
}
