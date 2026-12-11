// Calendar helpers in the club's time zone. A session at 7pm Saturday local time is a Saturday,
// whatever the UTC date is. Weeks start on Monday (ISO).

export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // 1 = Monday ... 7 = Sunday

const WEEKDAYS: Record<string, IsoWeekday> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function localParts(at: Date, timeZone: string) {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		weekday: 'short'
	}).formatToParts(at);
	const get = (type: string) => parts.find((p) => p.type === type)!.value;
	return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')), weekday: WEEKDAYS[get('weekday')] };
}

/** The local calendar date, as YYYY-MM-DD. */
export function localDate(at: Date, timeZone: string): string {
	const { year, month, day } = localParts(at, timeZone);
	return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isoWeekday(at: Date, timeZone: string): IsoWeekday {
	return localParts(at, timeZone).weekday;
}

/** The local Monday of the week containing `at`, as YYYY-MM-DD (matches `weekly_deal_applied.week_start`). */
export function weekStart(at: Date, timeZone: string): string {
	const { year, month, day, weekday } = localParts(at, timeZone);
	const monday = new Date(Date.UTC(year, month - 1, day - (weekday - 1)));
	return monday.toISOString().slice(0, 10);
}
