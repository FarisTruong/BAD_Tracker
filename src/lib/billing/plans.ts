// Turns one coach action into everything that must be written, as a single `coach_post` payload.
// Pure: the server loads the data, these decide, and the database applies it all or nothing.
import { onCancelled, onExcused, onSpotConfirmed, type BookingRef, type BookingStatus } from './bookings';
import type { LedgerEntry, LedgerEntryDraft } from './ledger';
import type { MemberPricing } from './pricing';
import { isoWeekday, weekStart } from './week';
import { saturdayIsFree, weeklyDealOnAttendance, type WeekBooking } from './weekly-deal';

export interface NewBooking {
	id: string;
	session_id: string;
	member_id: string;
	status: 'booked' | 'waitlisted';
}

export interface BookingUpdate {
	id: string;
	from_status: BookingStatus;
	status: BookingStatus;
	excuse_reason?: string | null;
	cancelled_at?: string | null;
}

export interface DealWeek {
	member_id: string;
	week_start: string;
}

/** The argument to the `coach_post` database function. */
export interface CoachPost {
	new_bookings: NewBooking[];
	booking_updates: BookingUpdate[];
	ledger: LedgerEntryDraft[];
	deal_weeks: DealWeek[];
}

export const emptyPost = (): CoachPost => ({ new_bookings: [], booking_updates: [], ledger: [], deal_weeks: [] });

/** What we need to know about one member's week to price their sessions. */
export interface MemberWeek {
	memberId: string;
	pricing: MemberPricing;
	/** The member's bookings in the week of the session concerned. */
	weekBookings: WeekBooking[];
	/** Weeks (Monday dates) the 4-for-5 deal was already used. */
	appliedWeeks: Set<string>;
	/** Ledger entries for the member's bookings in that week. */
	entries: LedgerEntry[];
}

/** Charge for a confirmed spot, or nothing if it's a Saturday already earned through the 4-for-5 deal. */
function spot(mw: MemberWeek, bookingId: string, startsAt: Date, timeZone: string): Pick<CoachPost, 'ledger' | 'deal_weeks'> {
	const free = saturdayIsFree(
		{ memberId: mw.memberId, pricing: mw.pricing, weekBookings: mw.weekBookings, appliedWeeks: mw.appliedWeeks, timeZone },
		startsAt
	);
	if (free.free) return { ledger: [], deal_weeks: [{ member_id: mw.memberId, week_start: free.weekStart }] };
	return { ledger: onSpotConfirmed({ id: bookingId, memberId: mw.memberId }, mw.pricing, mw.entries), deal_weeks: [] };
}

/** The coach adds a member to a session: booked and charged if there's room, otherwise waitlisted (free). */
export function planAddToSession(args: {
	bookingId: string;
	sessionId: string;
	sessionStartsAt: Date;
	full: boolean;
	member: MemberWeek;
	timeZone: string;
}): CoachPost {
	const post = emptyPost();
	const status = args.full ? 'waitlisted' : 'booked';
	post.new_bookings.push({ id: args.bookingId, session_id: args.sessionId, member_id: args.member.memberId, status });
	if (status === 'booked') Object.assign(post, spot(args.member, args.bookingId, args.sessionStartsAt, args.timeZone));
	return post;
}

const MARKABLE: BookingStatus[] = ['booked', 'attended', 'no_show'];

/**
 * Mark attended or no-show. Money only moves when this completes a 4-for-5 week: then the Saturday
 * is credited. Switching between attended and no-show is allowed (to fix a mistake); the charge stays.
 */
export function planAttendance(args: {
	booking: BookingRef;
	status: 'attended' | 'no_show';
	member: MemberWeek;
	timeZone: string;
}): CoachPost {
	const { booking, status, member } = args;
	if (!MARKABLE.includes(booking.status)) {
		throw new Error(`a ${booking.status.replace('_', ' ')} booking can't be marked ${status.replace('_', '-')}`);
	}
	const post = emptyPost();
	if (booking.status === status) return post;
	post.booking_updates.push({ id: booking.id, from_status: booking.status, status });

	if (status === 'attended' && isoWeekday(booking.sessionStartsAt, args.timeZone) <= 5) {
		const weekBookings = member.weekBookings.map((b) => (b.id === booking.id ? { ...b, status } : b));
		const result = weeklyDealOnAttendance(
			{ memberId: member.memberId, pricing: member.pricing, weekBookings, appliedWeeks: member.appliedWeeks, timeZone: args.timeZone },
			weekStart(booking.sessionStartsAt, args.timeZone),
			member.entries
		);
		if (result.kind === 'credit') {
			post.ledger.push(result.entry);
			post.deal_weeks.push({ member_id: member.memberId, week_start: result.weekStart });
		}
	}
	return post;
}

/** Excuse a no-show: the charge is waived and the reason recorded. */
export function planExcuse(args: { booking: BookingRef; reason: string; entries: LedgerEntry[] }): CoachPost {
	const post = emptyPost();
	post.ledger.push(...onExcused(args.booking, args.reason, args.entries));
	post.booking_updates.push({ id: args.booking.id, from_status: 'no_show', status: 'excused', excuse_reason: args.reason.trim() });
	return post;
}

/**
 * Cancel a booking for a member. If it frees a spot in a session that hasn't started, the first person
 * on the waitlist is promoted and charged at their current rate.
 */
export function planCancel(args: {
	booking: BookingRef;
	now: Date;
	entries: LedgerEntry[];
	nextOnWaitlist: { bookingId: string; member: MemberWeek } | null;
	timeZone: string;
}): { post: CoachPost; status: 'cancelled' | 'late_cancelled'; promoted: boolean } {
	const { booking, now } = args;
	const result = onCancelled(booking, now, args.entries);
	const post = emptyPost();
	post.booking_updates.push({ id: booking.id, from_status: booking.status, status: result.status, cancelled_at: now.toISOString() });
	post.ledger.push(...result.entries);

	const freesSpot = booking.status === 'booked' && booking.sessionStartsAt.getTime() > now.getTime();
	const next = args.nextOnWaitlist;
	if (!freesSpot || !next) return { post, status: result.status, promoted: false };

	post.booking_updates.push({ id: next.bookingId, from_status: 'waitlisted', status: 'booked' });
	const charge = spot(next.member, next.bookingId, booking.sessionStartsAt, args.timeZone);
	post.ledger.push(...charge.ledger);
	post.deal_weeks.push(...charge.deal_weeks);
	return { post, status: result.status, promoted: true };
}
