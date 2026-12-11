// The 4-for-5 deal: a member on the deal who attends all 4 weekday sessions in a week gets that
// week's Saturday session free. Applied at most once per member per week (the database also enforces
// this with the weekly_deal_applied primary key).
import { credit, netForBookingCents, type LedgerEntry, type LedgerEntryDraft } from './ledger';
import type { MemberPricing } from './pricing';
import type { BookingStatus } from './bookings';
import { isoWeekday, localDate, weekStart } from './week';

export const WEEKDAY_SESSIONS_REQUIRED = 4;
const SATURDAY = 6;

export interface WeekBooking {
	id: string;
	status: BookingStatus;
	sessionStartsAt: Date;
}

export interface WeekContext {
	memberId: string;
	pricing: MemberPricing;
	/** The member's bookings in this week (any status). */
	weekBookings: readonly WeekBooking[];
	/** Monday dates (YYYY-MM-DD) for which the deal was already applied to this member. */
	appliedWeeks: ReadonlySet<string>;
	timeZone: string;
}

/** Did the member attend 4 different weekday (Mon-Fri) sessions this week? Excused or no-show ones don't count. */
export function attendedEnoughWeekdays(weekBookings: readonly WeekBooking[], timeZone: string): boolean {
	const attended = weekBookings.filter(
		(b) => b.status === 'attended' && isoWeekday(b.sessionStartsAt, timeZone) <= 5
	);
	return new Set(attended.map((b) => b.id)).size >= WEEKDAY_SESSIONS_REQUIRED;
}

function sameWeek(bookings: readonly WeekBooking[], week: string, timeZone: string) {
	return bookings.filter((b) => weekStart(b.sessionStartsAt, timeZone) === week);
}

export type WeeklyDealResult =
	| { kind: 'none'; reason: 'not_on_deal' | 'already_applied' | 'not_enough_weekdays' | 'no_saturday_charge' }
	| { kind: 'credit'; weekStart: string; entry: LedgerEntryDraft };

/**
 * Call when attendance is marked for a weekday session. If this completes the 4 weekdays and the
 * Saturday spot has already been charged, returns a credit equal to what is still owed for that
 * Saturday. The credit is linked to the Saturday booking, so a later reversal of that booking
 * never refunds it twice. Record `weekStart` in weekly_deal_applied in the same transaction.
 */
export function weeklyDealOnAttendance(
	ctx: WeekContext,
	week: string,
	existingEntries: readonly LedgerEntry[]
): WeeklyDealResult {
	if (!ctx.pricing.weekly_deal) return { kind: 'none', reason: 'not_on_deal' };
	if (ctx.appliedWeeks.has(week)) return { kind: 'none', reason: 'already_applied' };
	const bookings = sameWeek(ctx.weekBookings, week, ctx.timeZone);
	if (!attendedEnoughWeekdays(bookings, ctx.timeZone)) return { kind: 'none', reason: 'not_enough_weekdays' };

	const saturday = bookings.find(
		(b) => isoWeekday(b.sessionStartsAt, ctx.timeZone) === SATURDAY && netForBookingCents(existingEntries, b.id) > 0
	);
	// No charged Saturday yet: nothing to credit now. If they book it later, onSaturdayBooked skips the charge.
	if (!saturday) return { kind: 'none', reason: 'no_saturday_charge' };

	return {
		kind: 'credit',
		weekStart: week,
		entry: credit({
			memberId: ctx.memberId,
			bookingId: saturday.id,
			amountCents: netForBookingCents(existingEntries, saturday.id),
			note: `4-for-5 deal: Saturday ${localDate(saturday.sessionStartsAt, ctx.timeZone)} free`
		})
	};
}

/**
 * Call when confirming a Saturday spot for a member. If the deal for that week is already earned and
 * not yet used, the Saturday should not be charged: post no charge and record the week as applied.
 */
export function saturdayIsFree(ctx: WeekContext, saturdayStartsAt: Date): { free: false } | { free: true; weekStart: string } {
	if (!ctx.pricing.weekly_deal) return { free: false };
	if (isoWeekday(saturdayStartsAt, ctx.timeZone) !== SATURDAY) return { free: false };
	const week = weekStart(saturdayStartsAt, ctx.timeZone);
	if (ctx.appliedWeeks.has(week)) return { free: false };
	if (!attendedEnoughWeekdays(sameWeek(ctx.weekBookings, week, ctx.timeZone), ctx.timeZone)) return { free: false };
	return { free: true, weekStart: week };
}
