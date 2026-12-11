// Money is always an integer number of cents. Dollars exist only for display and input parsing.

export type Cents = number;

export function assertCents(value: number, label = 'amount'): asserts value is Cents {
	if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a whole number of cents, got ${value}`);
}

/** 1250 -> "$12.50", -300 -> "-$3.00". Uses integer maths only, never floats. */
export function formatCents(cents: Cents): string {
	assertCents(cents);
	const sign = cents < 0 ? '-' : '';
	const abs = Math.abs(cents);
	const dollars = Math.trunc(abs / 100).toLocaleString('en');
	const rest = String(abs % 100).padStart(2, '0');
	return `${sign}$${dollars}.${rest}`;
}

/**
 * Parse what someone typed ("12", "12.5", "$1,200.50") into cents without going through floats.
 * Returns null for anything that is not a plain non-negative amount with at most 2 decimals.
 */
export function parseDollarsToCents(input: string): Cents | null {
	const cleaned = input.trim().replace(/^\$/, '').replace(/,/g, '');
	const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
	if (!match) return null;
	const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
	return Number.isSafeInteger(cents) ? cents : null;
}
