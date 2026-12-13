import { parseDollarsToCents } from '#lib/billing/money.js';

export class FormError extends Error {}

export function text(form: FormData, name: string, { required = false, label = name } = {}): string | null {
	const value = String(form.get(name) ?? '').trim();
	if (!value) {
		if (required) throw new FormError(`Enter ${label}.`);
		return null;
	}
	return value;
}

export function requiredText(form: FormData, name: string, label = name): string {
	return text(form, name, { required: true, label })!;
}

/** A dollar amount typed by the coach, as cents. */
export function dollars(form: FormData, name: string, label = 'an amount'): number {
	const raw = String(form.get(name) ?? '');
	const cents = parseDollarsToCents(raw);
	if (cents === null) throw new FormError(`Enter ${label} like 20 or 16.67.`);
	return cents;
}

/** An optional dollar amount: blank means null. */
export function optionalDollars(form: FormData, name: string, label = 'an amount'): number | null {
	return String(form.get(name) ?? '').trim() ? dollars(form, name, label) : null;
}

export function integer(form: FormData, name: string, label = name, { min = 1, max = 1000 } = {}): number {
	const n = Number(form.get(name));
	if (!Number.isInteger(n) || n < min || n > max) throw new FormError(`Enter ${label} from ${min} to ${max}.`);
	return n;
}

export const checkbox = (form: FormData, name: string) => form.get(name) === 'on';
