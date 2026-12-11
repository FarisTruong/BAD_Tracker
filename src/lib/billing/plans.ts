// Turns a coach's attendance or excuse action into everything that must be written, as a single
// `coach_post` payload. Pure: the server loads the data, these decide, and the database applies it
// all or nothing. Booking and cancelling go through the locked book_session / cancel_booking
// database functions instead (supabase/migrations/*_booking_functions.sql), which follow the same rules.
import { onExcused, type BookingRef, type BookingStatus } from './bookings';
import type { LedgerEntry, LedgerEntryDraft } from './ledger';
import type { MemberPricing } from './pricing';
import { isoWeekday, weekStart } from './week';
import { weeklyDealOnAttendance, type WeekBooking } from './weekly-deal';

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
