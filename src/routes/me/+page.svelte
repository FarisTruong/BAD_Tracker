<script lang="ts">
	import { enhance } from '$app/forms';
	import Balance from '#lib/components/Balance.svelte';
	import Flash from '#lib/components/Flash.svelte';
	import { formatCents, formatDate, formatDay, formatSession, formatTime } from '#lib/format.js';
	import { btnDanger, card, chip, h1, h2, STATUS_TONE } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const TYPE_LABEL = { charge: 'Session', payment: 'Payment', credit: 'Credit', adjustment: 'Adjustment' } as const;
	const DAY = 24 * 60 * 60 * 1000;

	function confirmCancel(b: { status: string; starts_at: string }) {
		const late = b.status === 'booked' && new Date(b.starts_at).getTime() - Date.now() <= DAY;
		const message =
			b.status === 'waitlisted'
				? 'Leave the waitlist for this session?'
				: late
					? 'This session starts within 24 hours, so you will still be charged. Cancel anyway?'
					: 'Cancel this booking? You will not be charged.';
		return ({ cancel }: { cancel: () => void }) => {
			if (!confirm(message)) cancel();
		};
	}
</script>

<h1 class="{h1} mb-2">{data.member?.full_name}</h1>
<div class="mb-4"><Balance cents={data.balance_cents} size="large" /></div>
<Flash ok={form?.ok} error={form?.error} />

<section class="mb-8">
	<h2 class={h2}>Your sessions</h2>
	<ul class="space-y-3">
		{#each data.upcoming as b (b.id)}
			<li class="{card} space-y-3">
				<div>
					<div class="font-semibold">{formatDay(b.starts_at)}, {formatTime(b.starts_at)} – {formatTime(b.ends_at)}</div>
					{#if b.where}<div class="text-base text-slate-600">{b.where}</div>{/if}
					<div class="mt-2">
						<span class="{chip} {b.status === 'booked' ? STATUS_TONE.booked : STATUS_TONE.waitlisted}">
							{b.status === 'booked' ? 'Booked' : `Waitlist #${b.waitlist_position}`}
						</span>
					</div>
					{#if b.status === 'waitlisted'}
						<div class="text-base text-slate-600">You'll get a spot automatically if someone cancels, and only pay then.</div>
					{/if}
				</div>
				<form method="POST" action="?/cancel" use:enhance={confirmCancel(b)}>
					<input type="hidden" name="booking_id" value={b.id} />
					<button class="{btnDanger} w-full">{b.status === 'booked' ? 'Cancel booking' : 'Leave waitlist'}</button>
				</form>
			</li>
		{:else}
			<li class="text-slate-600">
				No upcoming sessions. <a href="/me/book" class="inline-flex min-h-12 items-center font-semibold text-blue-700 underline">Book one</a>.
			</li>
		{/each}
	</ul>
	<p class="mt-3 text-base text-slate-600">
		Cancel more than 24 hours before and you're not charged. Within 24 hours, or not turning up, is charged in full.
	</p>
</section>

<section class="mb-8">
	<h2 class={h2}>History</h2>
	<ul class="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
		{#each data.history as e (e.id)}
			<li class="flex items-start justify-between gap-3 p-3">
				<div>
					<div class="font-semibold">
						{TYPE_LABEL[e.type]}{e.payment_method ? ` (${e.payment_method === 'cash' ? 'cash' : 'bank transfer'})` : ''}
					</div>
					<div class="text-base text-slate-600">
						{#if e.session_starts_at}{formatSession(e.session_starts_at)} ·{/if}
						{formatDate(e.created_at)}
					</div>
					{#if e.note}<div class="text-base">{e.note}</div>{/if}
				</div>
				<div class="text-right whitespace-nowrap">
					<div class="font-semibold">{e.amount_cents > 0 ? '+' : '−'}{formatCents(Math.abs(e.amount_cents))}</div>
					<div class="text-base text-slate-600">balance {formatCents(e.balance_after)}</div>
				</div>
			</li>
		{:else}
			<li class="p-3 text-slate-600">Nothing yet.</li>
		{/each}
	</ul>
	<p class="mt-3 text-base text-slate-600">+ adds to what you owe, − takes it off.</p>
</section>
