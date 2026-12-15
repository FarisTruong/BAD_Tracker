// Server-side coach operations: load what the billing rules need, plan, then apply with one coach_post call.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/database.types.js';
import {
	CLUB_TIME_ZONE,
	credit,
	payment,
	planAttendance,
	planExcuse,
	weekStart,
	type BookingRef,
	type CoachPost,
	type MemberWeek,
	type PaymentMethod
} from '#lib/billing/index.js';
import { emptyPost } from '#lib/billing/plans.js';

type Db = SupabaseClient<Database>;

/** A problem the coach should see as a plain message. */
export class CoachError extends Error {}

const FRIENDLY: Record<string, string> = {
	session_full: 'That session just filled up.',
	already_booked: 'Already booked on this session.',
	no_rate: 'Set a rate for this member before adding them to sessions.',
	session_started: 'That session has already started.',
	cannot_cancel: 'Only a booked or waitlisted spot can be cancelled.',
	member_inactive: 'This member is inactive.',
	not_allowed: "You can't change someone else's booking.",
	no_member_record: 'Your login is not linked to a member yet. Ask the coach to link it.',
	booking_changed: 'That booking was changed by someone else. Reload and try again.',
	ledger_entries_one_charge_per_booking: 'That booking has already been charged.',
	weekly_deal_applied_pkey: 'The 4-for-5 deal was already applied for that week.',
	already_coaching: 'They are already a coach on this session.',
	coach_is_playing: 'They are booked as a player on this session. Cancel their booking first.',
	coach_is_coaching: 'They are coaching this session, so they cannot also be booked as a player.',
	no_coaching_rate: 'Set a coaching rate for them first, or type a rate for this session.',
	not_coaching: 'They are not a coach on this session.',
	capacity_below_booked: 'More people are already booked than that. Cancel someone first, or pick a bigger number.',
	capacity_out_of_range: 'Pick between 1 and 200 spots.',
	session_cancelled: 'This session is cancelled, so nobody can be added to it. Restore it first.',
	already_cancelled: 'This session is already cancelled.',
	not_cancelled: 'This session is not cancelled.',
	cancel_first: 'Cancel the session first. Only cancelled sessions can be deleted.',
	series_has_bookings: 'Some upcoming sessions of this weekly session still have people on them. Cancel those sessions first, then delete it.'
};

export function friendly(message: string): string {
	for (const [key, text] of Object.entries(FRIENDLY)) if (message.includes(key)) return text;
	return message;
}

type Result = { data: unknown; error: { message: string } | null };

/** Unwrap a query result that may legitimately be empty (maybeSingle). */
export function maybe<R extends Result>(result: R): R['data'] {
	if (result.error) throw new CoachError(friendly(result.error.message));
	return result.data;
}

/** Unwrap a query result that must have data. */
export function must<R extends Result>(result: R): NonNullable<R['data']> {
	const data = maybe(result);
	if (data === null || data === undefined) throw new CoachError('Not found. It may have been removed.');
	return data as NonNullable<R['data']>;
}

export async function applyPost(db: Db, post: CoachPost): Promise<void> {
	const empty = !post.new_bookings.length && !post.booking_updates.length && !post.ledger.length && !post.deal_weeks.length;
	if (empty) return;
	maybe(await db.rpc('coach_post', { p: JSON.parse(JSON.stringify(post)) }));
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/** Everything about a member's week that pricing needs. `around` is any moment in that week. */
async function loadMemberWeek(db: Db, memberId: string, around: Date): Promise<MemberWeek> {
	const week = weekStart(around, CLUB_TIME_ZONE);
	// Generous UTC window, then filter to the exact local week.
	const from = new Date(`${week}T00:00:00Z`);
	from.setUTCDate(from.getUTCDate() - 1);
	const to = new Date(from);
	to.setUTCDate(to.getUTCDate() + 9);

	const [pricing, bookings, applied] = await Promise.all([
		db.from('member_pricing').select('rate_cents, weekly_deal').eq('member_id', memberId).maybeSingle(),
		db
			.from('bookings')
			.select('id, status, sessions!inner(starts_at)')
			.eq('member_id', memberId)
			.gte('sessions.starts_at', from.toISOString())
			.lt('sessions.starts_at', to.toISOString()),
		db.from('weekly_deal_applied').select('week_start').eq('member_id', memberId).eq('week_start', week)
	]);

	const price = maybe(pricing);
	if (!price) throw new CoachError('Set a rate for this member before adding them to sessions.');

	const weekBookings = must(bookings)
		.map((b) => ({ id: b.id, status: b.status, sessionStartsAt: new Date(b.sessions.starts_at) }))
		.filter((b) => weekStart(b.sessionStartsAt, CLUB_TIME_ZONE) === week);

	const ids = weekBookings.map((b) => b.id);
	const entries = ids.length
		? must(await db.from('ledger_entries').select('member_id, booking_id, type, amount_cents').in('booking_id', ids))
		: [];

	return {
		memberId,
		pricing: price,
		weekBookings,
		appliedWeeks: new Set(must(applied).map((a) => a.week_start)),
		entries
	};
}

async function loadBooking(db: Db, bookingId: string) {
	const b = must(
		await db
			.from('bookings')
			.select('id, member_id, session_id, status, sessions!inner(starts_at)')
			.eq('id', bookingId)
			.single()
	);
	const ref: BookingRef = { id: b.id, memberId: b.member_id, status: b.status, sessionStartsAt: new Date(b.sessions.starts_at) };
	return { ref, sessionId: b.session_id };
}

async function bookingEntries(db: Db, bookingId: string) {
	return must(await db.from('ledger_entries').select('member_id, booking_id, type, amount_cents').eq('booking_id', bookingId));
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

type BookResult = { booking_id: string; status: 'booked' | 'waitlisted'; waitlist_position: number | null; charged_cents: number };
export type CancelResult = {
	status: 'cancelled' | 'late_cancelled';
	refunded_cents: number;
	promoted_booking_id: string | null;
	promoted_member_id: string | null;
};

/**
 * Add a member to a session through the locked book_session function: booked and charged if there's
 * room, otherwise waitlisted (free).
 */
export async function addToSession(db: Db, sessionId: string, memberId: string): Promise<'booked' | 'waitlisted'> {
	const result = must(await db.rpc('book_session', { p_session_id: sessionId, p_member_id: memberId })) as BookResult;
	return result.status;
}

export async function markAttendance(db: Db, bookingId: string, status: 'attended' | 'no_show') {
	const { ref } = await loadBooking(db, bookingId);
	const member = await loadMemberWeek(db, ref.memberId, ref.sessionStartsAt);
	try {
		await applyPost(db, planAttendance({ booking: ref, status, member, timeZone: CLUB_TIME_ZONE }));
	} catch (e) {
		if (e instanceof CoachError) throw e;
		throw new CoachError((e as Error).message);
	}
}

export async function excuseNoShow(db: Db, bookingId: string, reason: string) {
	const { ref } = await loadBooking(db, bookingId);
	try {
		await applyPost(db, planExcuse({ booking: ref, reason, entries: await bookingEntries(db, bookingId) }));
	} catch (e) {
		if (e instanceof CoachError) throw e;
		throw new CoachError((e as Error).message);
	}
}

/** Cancel on a member's behalf (24h rule); the locked cancel_booking function promotes the waitlist. */
export async function cancelBooking(db: Db, bookingId: string): Promise<CancelResult> {
	return must(await db.rpc('cancel_booking', { p_booking_id: bookingId })) as CancelResult;
}

export async function recordPayment(db: Db, memberId: string, amountCents: number, method: PaymentMethod, note: string | null) {
	const post = emptyPost();
	try {
		post.ledger.push(payment({ memberId, amountCents, method, note }));
	} catch (e) {
		throw new CoachError((e as Error).message);
	}
	await applyPost(db, post);
}

export async function postCredit(db: Db, memberId: string, amountCents: number, note: string) {
	const post = emptyPost();
	try {
		post.ledger.push(credit({ memberId, amountCents, note }));
	} catch (e) {
		throw new CoachError((e as Error).message);
	}
	await applyPost(db, post);
}
