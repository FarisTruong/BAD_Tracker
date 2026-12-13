// The ledger is the single source of truth. Sign rule (enforced by the database too):
// charges positive; payments and credits negative; adjustments are corrections (reversals negative).
// Entries are never edited or deleted: a correction is a new entry.
import { assertCents, type Cents } from './money';
import { sessionPriceCents, type MemberPricing } from './pricing';

export type LedgerEntryType = 'charge' | 'payment' | 'credit' | 'adjustment';
export type PaymentMethod = 'cash' | 'transfer';

/** A new row for `ledger_entries`. id, created_by and created_at are filled in by the database. */
export interface LedgerEntryDraft {
	member_id: string;
	booking_id: string | null;
	type: LedgerEntryType;
	amount_cents: Cents;
	payment_method: PaymentMethod | null;
	note: string | null;
}

/** The fields of a stored entry that money logic needs. */
export type LedgerEntry = Pick<LedgerEntryDraft, 'member_id' | 'booking_id' | 'type' | 'amount_cents'>;

/** What the member owes: positive means they owe money, negative means they are in credit. */
export function balanceCents(entries: readonly Pick<LedgerEntry, 'amount_cents'>[]): Cents {
	return entries.reduce((sum, e) => sum + e.amount_cents, 0);
}

/** Everything posted against one booking (charge, deal credit, reversals) added up. */
export function netForBookingCents(entries: readonly LedgerEntry[], bookingId: string): Cents {
	return balanceCents(entries.filter((e) => e.booking_id === bookingId));
}

/**
 * The charge for a confirmed spot (a booking, or a promotion off the waitlist), at the member's
 * price at this moment. Returns null if this booking was already charged (so it is charged once)
 * or if the session is free for them.
 */
export function chargeForSpot(args: {
	memberId: string;
	bookingId: string;
	pricing: MemberPricing;
	/** The session's own price for everyone, if it has one. */
	sessionPriceCents?: Cents | null;
	existingEntries: readonly LedgerEntry[];
	note?: string | null;
}): LedgerEntryDraft | null {
	const alreadyCharged = args.existingEntries.some((e) => e.booking_id === args.bookingId && e.type === 'charge');
	if (alreadyCharged) return null;
	const amount = sessionPriceCents(args.pricing, args.sessionPriceCents ?? null);
	if (amount === 0) return null;
	return {
		member_id: args.memberId,
		booking_id: args.bookingId,
		type: 'charge',
		amount_cents: amount,
		payment_method: null,
		note: args.note ?? null
	};
}

/** A payment of any size: one session, several at once, or part of what is owed. Never tied to a session. */
export function payment(args: { memberId: string; amountCents: Cents; method: PaymentMethod; note?: string | null }): LedgerEntryDraft {
	assertCents(args.amountCents);
	if (args.amountCents <= 0) throw new Error('a payment must be more than $0.00');
	return {
		member_id: args.memberId,
		booking_id: null,
		type: 'payment',
		amount_cents: -args.amountCents,
		payment_method: args.method,
		note: args.note ?? null
	};
}

/**
 * A credit taken off what the member owes, with a note saying why. Used for coaching pay,
 * and when a trainee buys something for the coach (e.g. food): the amount comes off the buyer's balance.
 */
export function credit(args: { memberId: string; amountCents: Cents; note: string; bookingId?: string | null }): LedgerEntryDraft {
	assertCents(args.amountCents);
	if (args.amountCents <= 0) throw new Error('a credit must be more than $0.00');
	if (!args.note.trim()) throw new Error('a credit needs a note saying what it is for');
	return {
		member_id: args.memberId,
		booking_id: args.bookingId ?? null,
		type: 'credit',
		amount_cents: -args.amountCents,
		payment_method: null,
		note: args.note.trim()
	};
}

/**
 * Cancels out whatever is still owed for one booking (early cancellation, excused no-show).
 * Returns null when nothing is owed for it, so applying it twice never refunds twice.
 */
export function reverseBooking(args: {
	memberId: string;
	bookingId: string;
	existingEntries: readonly LedgerEntry[];
	note: string;
}): LedgerEntryDraft | null {
	const owed = netForBookingCents(args.existingEntries, args.bookingId);
	if (owed <= 0) return null;
	return {
		member_id: args.memberId,
		booking_id: args.bookingId,
		type: 'adjustment',
		amount_cents: -owed,
		payment_method: null,
		note: args.note
	};
}
