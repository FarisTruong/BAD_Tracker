// Shared Tailwind classes. The coach uses this on a phone at the hall: large text, big tap targets, strong contrast.
// Colours come from the theme in routes/layout.css (blue = court green, red = clay, slate = neutrals).
export const btn =
	'inline-flex min-h-12 items-center justify-center rounded-lg px-4 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50';
export const btnPrimary = `${btn} bg-blue-700 text-white hover:bg-blue-800`;
export const btnSecondary = `${btn} border border-slate-300 bg-white text-slate-900 hover:bg-slate-100`;
export const btnDanger = `${btn} border border-red-700 bg-white text-red-800 hover:bg-red-50`;
export const input = 'block min-h-12 w-full rounded-lg border-slate-300 text-lg focus:border-blue-600 focus:ring-blue-600';
export const label = 'mb-1 block text-base font-semibold text-slate-700';
export const card = 'rounded-xl border border-slate-200 bg-white p-4';
export const h1 = 'mb-4 font-display text-3xl font-bold';
export const h2 = 'mb-3 font-display text-xl font-bold';

/** Small stat tile: label, big number, optional caption. */
export const stat = 'rounded-xl border border-slate-200 bg-white px-4 py-3';
export const statLabel = 'text-sm font-medium text-slate-600';
export const statValue = 'mt-1 font-display text-3xl font-bold';

/** Pill used for booking statuses. Always shows the word, never colour alone. */
export const chip = 'inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold whitespace-nowrap';
export const STATUS_TONE: Record<string, string> = {
	booked: 'bg-slate-100 text-slate-800',
	waitlisted: 'bg-purple-50 text-purple-900',
	cancelled: 'bg-slate-100 text-slate-700',
	late_cancelled: 'bg-red-100 text-red-900',
	attended: 'bg-blue-50 text-blue-900',
	no_show: 'bg-red-100 text-red-900',
	excused: 'bg-sky-50 text-sky-900'
};
