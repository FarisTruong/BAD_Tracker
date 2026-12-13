import { assertCents, type Cents } from './money';

/** Mirrors the `member_pricing` table. */
export interface MemberPricing {
	/** This member's own price per session. There are no standing discounts: a lower price is a lower rate. */
	rate_cents: Cents;
	/** On the 4-for-5 deal (off by default, set per member by the coach). */
	weekly_deal: boolean;
}

/**
 * What one session costs this member right now: the session's own price if it has one (one price for
 * everyone, e.g. Friday night), otherwise the member's rate. The result is copied into the charge when
 * a spot is confirmed, so later rate or price changes never touch past charges.
 */
export function sessionPriceCents(p: MemberPricing, sessionPrice: Cents | null = null): Cents {
	const price = sessionPrice ?? p.rate_cents;
	assertCents(price, sessionPrice === null ? 'rate_cents' : 'session price');
	if (price < 0) throw new Error('price cannot be negative');
	return price;
}
