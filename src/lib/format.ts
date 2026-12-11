import { CLUB_TIME_ZONE } from './billing/club';
import { formatCents } from './billing/money';

const tz = { timeZone: CLUB_TIME_ZONE };

/** "Mon 4 Jan" */
export const formatDay = (iso: string | Date) =>
	new Date(iso).toLocaleDateString('en-AU', { ...tz, weekday: 'short', day: 'numeric', month: 'short' });

/** "6:00 pm" */
export const formatTime = (iso: string | Date) =>
	new Date(iso).toLocaleTimeString('en-AU', { ...tz, hour: 'numeric', minute: '2-digit' });

/** "Mon 4 Jan, 6:00 pm" */
export const formatSession = (iso: string | Date) => `${formatDay(iso)}, ${formatTime(iso)}`;

/** "4 Jan 2027" */
export const formatDate = (iso: string | Date) =>
	new Date(iso).toLocaleDateString('en-AU', { ...tz, day: 'numeric', month: 'short', year: 'numeric' });

export const WEEKDAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "18:00:00" -> "6:00 pm" */
export function formatClock(time: string): string {
	const [h, m] = time.split(':').map(Number);
	const suffix = h >= 12 ? 'pm' : 'am';
	return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Words and amount together, so "owes money" never depends on colour alone. */
export function describeBalance(cents: number): { text: string; tone: 'owes' | 'credit' | 'clear' } {
	if (cents > 0) return { text: `Owes ${formatCents(cents)}`, tone: 'owes' };
	if (cents < 0) return { text: `In credit ${formatCents(-cents)}`, tone: 'credit' };
	return { text: 'Paid up', tone: 'clear' };
}

export const STATUS_LABEL: Record<string, string> = {
	booked: 'Booked',
	waitlisted: 'Waitlist',
	cancelled: 'Cancelled',
	late_cancelled: 'Late cancel',
	attended: 'Attended',
	no_show: 'No-show',
	excused: 'Excused'
};

export { formatCents };
