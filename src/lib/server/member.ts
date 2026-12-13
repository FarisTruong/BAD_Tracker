// Server-side member self-service: book and cancel their own sessions through the locked database functions.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/database.types.js';
import { CoachError, friendly } from './coach';

type Db = SupabaseClient<Database>;

// Messages worded for the member rather than the coach.
const FOR_MEMBERS: Record<string, string> = {
	no_rate: "Your coach hasn't set your session price yet, so you can't book online. Ask your coach.",
	member_inactive: 'Your membership is inactive. Ask your coach.',
	already_booked: "You're already on this session.",
	no_member_record: "Your login isn't linked to your player record yet. Ask your coach to link it."
};

function memberMessage(message: string): string {
	for (const [key, text] of Object.entries(FOR_MEMBERS)) if (message.includes(key)) return text;
	return friendly(message);
}

export type BookResult = { booking_id: string; status: 'booked' | 'waitlisted'; waitlist_position: number | null; charged_cents: number };
export type CancelResult = { status: 'cancelled' | 'late_cancelled'; refunded_cents: number };

export async function bookMySpot(db: Db, sessionId: string): Promise<BookResult> {
	const { data, error } = await db.rpc('book_session', { p_session_id: sessionId });
	if (error) throw new CoachError(memberMessage(error.message));
	return data as BookResult;
}

export async function cancelMyBooking(db: Db, bookingId: string): Promise<CancelResult> {
	const { data, error } = await db.rpc('cancel_booking', { p_booking_id: bookingId });
	if (error) throw new CoachError(memberMessage(error.message));
	return data as CancelResult;
}
