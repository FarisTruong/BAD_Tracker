// Server-side coach operations: load what the billing rules need, plan, then apply with one coach_post call.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Enums } from '#lib/database.types.js';
import {
	CLUB_TIME_ZONE,
	credit,
	payment,
	planAddToSession,
	planAttendance,
	planCancel,
	planExcuse,
	weekStart,
	type BookingRef,
	type CoachPost,
	type MemberWeek,
	type PaymentMethod
} from '#lib/billing/index.js';
import { emptyPost } from '#lib/billing/plans.js';

type Db = SupabaseClient<Database>;
type BookingStatus = Enums<'booking_status'>;

/** A problem the coach should see as a plain message. */
export class CoachError extends Error {}

const FRIENDLY: Record<string, string> = {
	session_full: 'That session just filled up.',
	booking_changed: 'That booking was changed by someone else. Reload and try again.',
	ledger_entries_one_charge_per_booking: 'That booking has already been charged.',
	weekly_deal_applied_pkey: 'The 4-for-5 deal was already applied for that week.'
};

function friendly(message: string): string {
	for (const [key, text] of Object.entries(FRIENDLY)) if (message.includes(key)) return text;
	return message;
}

type Result = { data: unknown; error: { message: string } | null };

/** Unwrap a query result that may legitimately be empty (maybeSingle). */
function maybe<R extends Result>(result: R): R['data'] {
	if (result.error) throw new CoachError(friendly(result.error.message));
	return result.data;
}

/** Unwrap a query result that must have data. */
function must<R extends Result>(result: R): NonNullable<R['data']> {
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

const TAKES_A_SPOT: BookingStatus[] = ['booked', 'attended', 'no_show', 'excused'];

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** Add a member to a session. Returns whether they got a spot or went on the waitlist. */
export async function addToSession(db: Db, sessionId: string, memberId: string): Promise<'booked' | 'waitlisted'> {
	const session = must(await db.from('sessions').select('id, starts_at, capacity').eq('id', sessionId).single());
	const startsAt = new Date(session.starts_at);
	const member = await loadMemberWeek(db, memberId, startsAt);
	const { count, error } = await db
		.from('bookings')
		.select('id', { count: 'exact', head: true })
		.eq('session_id', sessionId)
		.in('status', TAKES_A_SPOT);
	if (error) throw new CoachError(error.message);

	const plan = (full: boolean) =>
		planAddToSession({ bookingId: crypto.randomUUID(), sessionId, sessionStartsAt: startsAt, full, member, timeZone: CLUB_TIME_ZONE });

	const full = (count ?? 0) >= session.capacity;
	try {
		await applyPost(db, plan(full));
		return full ? 'waitlisted' : 'booked';
	} catch (e) {
		// Someone took the last spot between our count and the locked check: waitlist instead.
		if (!full && e instanceof CoachError && e.message === FRIENDLY.session_full) {
			await applyPost(db, plan(true));
			return 'waitlisted';
		}
		throw e;
	}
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

/** Cancel on a member's behalf; promotes the first person on the waitlist if a spot frees up. */
export async function cancelBooking(db: Db, bookingId: string, now = new Date()) {
	const { ref, sessionId } = await loadBooking(db, bookingId);
	const waiting = must(
		await db
			.from('bookings')
			.select('id, member_id')
			.eq('session_id', sessionId)
			.eq('status', 'waitlisted')
			.order('waitlist_position')
			.limit(1)
	);
	const nextOnWaitlist = waiting[0]
		? { bookingId: waiting[0].id, member: await loadMemberWeek(db, waiting[0].member_id, ref.sessionStartsAt) }
		: null;
	try {
		const result = planCancel({ booking: ref, now, entries: await bookingEntries(db, bookingId), nextOnWaitlist, timeZone: CLUB_TIME_ZONE });
		await applyPost(db, result.post);
		return result;
	} catch (e) {
		if (e instanceof CoachError) throw e;
		throw new CoachError((e as Error).message);
	}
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
