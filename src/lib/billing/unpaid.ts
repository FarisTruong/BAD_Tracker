// Which sessions are still unpaid.
// Payments are never tied to a session (cash often arrives as a lump sum), so this is worked out the
// way a bookkeeper would: payments and credits pay off the oldest sessions first, and whatever is left
// over is unpaid. The unpaid amounts always add up to exactly what the member owes.
import type { Cents } from './money';

export interface UnpaidEntry {
	booking_id: string | null;
	amount_cents: Cents;
	created_at: string;
	note?: string | null;
	/** When the booked session starts, for entries tied to a booking. */
	session_starts_at?: string | null;
	session_label?: string | null;
}

export interface UnpaidItem {
	/** booking id, or the entry's own key for a charge not tied to a session. */
	key: string;
	/** Session start, or when the entry was made for other charges. */
	when: string;
	label: string | null;
	isSession: boolean;
	/** What it cost after any reversals or deals. */
	cost_cents: Cents;
	/** What is still unpaid. Less than cost when it has been partly paid. */
	owing_cents: Cents;
}

export interface UnpaidSummary {
	items: UnpaidItem[];
	sessions: number;
	total_cents: Cents;
}

export function unpaidSessions(entries: readonly UnpaidEntry[]): UnpaidSummary {
	// 1. What each session cost, net of reversals and deal credits posted against it.
	const costs = new Map<string, UnpaidItem>();
	// 2. Money in that isn't tied to a session: payments, credits, general adjustments.
	let pool = 0;

	entries.forEach((e, i) => {
		if (e.booking_id) {
			const item = costs.get(e.booking_id) ?? {
				key: e.booking_id,
				when: e.session_starts_at ?? e.created_at,
				label: e.session_label ?? null,
				isSession: true,
				cost_cents: 0,
				owing_cents: 0
			};
			item.cost_cents += e.amount_cents;
			costs.set(e.booking_id, item);
		} else if (e.amount_cents > 0) {
			// A charge not tied to a session (e.g. a manual debit): owed like a session.
			costs.set(`entry-${i}`, {
				key: `entry-${i}`,
				when: e.created_at,
				label: e.note ?? null,
				isSession: false,
				cost_cents: e.amount_cents,
				owing_cents: 0
			});
		} else {
			pool -= e.amount_cents;
		}
	});

	// Sessions whose net is negative (rare: a credit posted against a booking) add to the pool.
	const owed = [...costs.values()].filter((item) => {
		if (item.cost_cents > 0) return true;
		pool -= item.cost_cents;
		return false;
	});

	// 3. Pay off the oldest first.
	owed.sort((a, b) => a.when.localeCompare(b.when));
	const items: UnpaidItem[] = [];
	for (const item of owed) {
		const paid = Math.min(pool, item.cost_cents);
		pool -= paid;
		if (item.cost_cents - paid > 0) items.push({ ...item, owing_cents: item.cost_cents - paid });
	}

	return {
		items,
		sessions: items.filter((i) => i.isSession).length,
		total_cents: items.reduce((sum, i) => sum + i.owing_cents, 0)
	};
}
