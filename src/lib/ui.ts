// Shared Tailwind classes. The coach uses this on a phone at the hall: large text, big tap targets, strong contrast.
export const btn =
	'inline-flex min-h-12 items-center justify-center rounded-lg px-4 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50';
export const btnPrimary = `${btn} bg-blue-700 text-white hover:bg-blue-800`;
export const btnSecondary = `${btn} border border-slate-400 bg-white text-slate-900 hover:bg-slate-100`;
export const btnDanger = `${btn} border border-red-700 bg-white text-red-800 hover:bg-red-50`;
export const input = 'block min-h-12 w-full rounded-lg border-slate-400 text-lg';
export const label = 'mb-1 block font-semibold';
export const card = 'rounded-xl border border-slate-200 bg-white p-4';
export const h1 = 'mb-4 text-3xl font-bold';
export const h2 = 'mb-3 text-xl font-bold';
