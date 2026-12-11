// What happens to money when a booking changes. These return ledger entries to post; they never edit old ones.
import { chargeForSpot, reverseBooking, type LedgerEntry, type LedgerEntryDraft } from './ledger';
import type { MemberPricing } from './pricing';

export type BookingStatus =
	| 'booked'
	| 'waitlisted'
	| 'cancelled'
	| 'late_cancelled'
	| 'attended'
	| 'no_show'
	| 'excused';

/** Cancelling more than this long before the session is free. */
export const FREE_CANCELLATION_MS = 24 * 60 * 60 * 1000;

export interface BookingRef {
	id: string;
	memberId: string;
	status: BookingStatus;
	sessionStartsAt: Date;
}

/** A spot was confirmed: a straight booking, or a promotion off the waitlist. Charged once, at today's price. */
export function onSpotConfirmed(
	booking: Pick<BookingRef, 'id' | 'memberId'>,
	pricing: MemberPricing,
	existingEntries: readonly LedgerEntry[]
): LedgerEntryDraft[] {
	const charge = chargeForSpot({ memberId: booking.memberId, bookingId: booking.id, pricing, existingEntries });
	return charge ? [charge] : [];
}

/** Joining the waitlist costs nothing. */
export function onWaitlisted(): LedgerEntryDraft[] {
	return [];
}

/**
 * Cancelling. More than 24h before: status 'cancelled' and the charge is reversed.
 * Within 24h: status 'late_cancelled' and the charge stays. Leaving the waitlist is always free.
 */
export function onCancelled(
	booking: BookingRef,
	cancelledAt: Date,
	existingEntries: readonly LedgerEntry[]
): { status: 'cancelled' | 'late_cancelled'; entries: LedgerEntryDraft[] } {
	if (booking.status !== 'booked' && booking.status !== 'waitlisted') {
		throw new Error(`a ${booking.status} booking cannot be cancelled`);
	}
	const early = booking.sessionStartsAt.getTime() - cancelledAt.getTime() > FREE_CANCELLATION_MS;
	if (booking.status === 'waitlisted' || early) {
		const reversal = reverseBooking({
			memberId: booking.memberId,
			bookingId: booking.id,
			existingEntries,
			note: 'Cancelled more than 24 hours before the session'
		});
		return { status: 'cancelled', entries: reversal ? [reversal] : [] };
	}
	return { status: 'late_cancelled', entries: [] };
}

/** A no-show keeps its charge. */
export function onNoShow(): LedgerEntryDraft[] {
	return [];
}

/** The coach excuses a no-show: the charge is waived with an adjustment that records the reason. */
export function onExcused(booking: BookingRef, reason: string, existingEntries: readonly LedgerEntry[]): LedgerEntryDraft[] {
	if (!reason.trim()) throw new Error('excusing a no-show needs a reason');
	if (booking.status !== 'no_show') throw new Error(`only a no-show can be excused, this booking is ${booking.status}`);
	const waiver = reverseBooking({
		memberId: booking.memberId,
		bookingId: booking.id,
		existingEntries,
		note: `Excused: ${reason.trim()}`
	});
	return waiver ? [waiver] : [];
}
