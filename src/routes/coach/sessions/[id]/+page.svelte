<script lang="ts">
	import { enhance } from '$app/forms';
	import Flash from '#lib/components/Flash.svelte';
	import { formatCents, formatDay, formatTime, STATUS_LABEL } from '#lib/format.js';
	import { btnDanger, btnPrimary, btnSecondary, card, chip, h1, h2, input, label, STATUS_TONE } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let excusing = $state<string | null>(null);
	let changingSpots = $state(false);
	const confirmCancelSession = ({ cancel }: { cancel: () => void }) => {
		const people = data.roster.length + data.waitlist.length;
		if (!confirm(`Cancel this session?${people ? ` ${people} ${people === 1 ? 'person' : 'people'} will be refunded and taken off it.` : ''}`)) cancel();
	};
	const confirmDelete = ({ cancel }: { cancel: () => void }) => {
		if (!confirm('Delete this cancelled session? It disappears from the app. Everyone\'s refunds stay in their history.')) cancel();
	};
	const confirmRestore = ({ cancel }: { cancel: () => void }) => {
		if (!confirm('Restore this session? It opens for bookings again, but people who were on it are not put back.')) cancel();
	};
	let coachId = $state('');
	let coachRate = $state('');
	const pickCoach = () => {
		const c = data.coachable.find((m) => m.id === coachId);
		coachRate = c?.rate_cents ? (c.rate_cents / 100).toFixed(2) : '';
	};
	const hours = $derived(
		(new Date(data.session.ends_at).getTime() - new Date(data.session.starts_at).getTime()) / 3_600_000
	);
	const confirmRemoveCoach = (name: string) =>
		(({ cancel }: { cancel: () => void }) => {
			if (!confirm(`Remove ${name} as a coach? Their coaching pay for this session is reversed.`)) cancel();
		});

	const started = $derived(new Date(data.session.starts_at).getTime() <= Date.now());
	const toMark = $derived(data.roster.filter((b) => b.status === 'booked').length);

	const toggle = (on: boolean, tone: 'green' | 'red') =>
		on
			? `${btnSecondary} ${tone === 'green' ? 'border-green-700 bg-green-700 text-white hover:bg-green-800' : 'border-red-700 bg-red-700 text-white hover:bg-red-800'}`
			: btnSecondary;

	const confirmCancel = (name: string) =>
		(({ cancel }: { cancel: () => void }) => {
			if (!confirm(`Cancel ${name}'s booking?`)) cancel();
		});
</script>

<a href="/coach/sessions" class="mb-2 inline-block min-h-12 py-3 font-semibold text-blue-700">← Sessions</a>
<h1 class="{h1} mb-1">{formatDay(data.session.starts_at)}, {formatTime(data.session.starts_at)}</h1>
<p class="mb-3 text-slate-700">{[data.session.squad, data.session.location].filter(Boolean).join(' · ')}</p>
{#if data.session.cancelled_at}
	<div class="mb-4 rounded-xl border border-red-300 bg-red-50 p-4">
		<p class="font-display text-xl font-bold text-red-900">Cancelled</p>
		<p class="text-base text-red-900">
			Cancelled {formatDay(data.session.cancelled_at)}{data.session.cancel_reason ? `: ${data.session.cancel_reason}` : ''}.
			Everyone was refunded and taken off it.
		</p>
		<div class="mt-3 grid grid-cols-2 gap-3">
			<form method="POST" action="?/restore" use:enhance={confirmRestore}>
				<button class="{btnSecondary} w-full">Restore</button>
			</form>
			<form method="POST" action="?/deleteSession" use:enhance={confirmDelete}>
				<button class="{btnDanger} w-full">Delete</button>
			</form>
		</div>
	</div>
{:else}
<div class="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
	<div class="mb-2 flex justify-between text-base">
		<span class="font-semibold">{data.roster.length} / {data.session.capacity} booked</span>
		{#if data.waitlist.length}<span class="text-slate-600">{data.waitlist.length} waiting</span>{/if}
	</div>
	<div class="h-2 rounded-full bg-slate-100" aria-hidden="true">
		<div class="h-2 rounded-full bg-blue-700" style="width: {Math.min(100, (data.roster.length / Math.max(1, data.session.capacity)) * 100)}%"></div>
	</div>
	{#if changingSpots}
		<form
			method="POST"
			action="?/spots"
			class="mt-3 space-y-2"
			use:enhance={() =>
				({ update, result }) => {
					update({ reset: false });
					if (result.type === 'success') changingSpots = false;
				}}
		>
			<div class="flex items-end gap-3">
				<label class="w-32">
					<span class={label}>Spots</span>
					<input name="capacity" type="number" min={Math.max(1, data.roster.length)} max="200" required class={input} value={data.session.capacity} />
				</label>
				<button class="{btnPrimary} flex-1">Save</button>
				<button type="button" class={btnSecondary} onclick={() => (changingSpots = false)}>Cancel</button>
			</div>
			{#if data.waitlist.length}
				<p class="text-base text-slate-600">Adding spots moves people up off the waitlist in order, and charges them.</p>
			{/if}
		</form>
	{:else}
		<button type="button" class="mt-2 min-h-12 font-semibold text-blue-700 underline" onclick={() => (changingSpots = true)}>Change spots</button>
	{/if}
</div>
{/if}
<Flash ok={form?.ok} error={form?.error} />

{#if !data.session.cancelled_at}
{#if started && toMark}
	<p class="mb-4 rounded-lg border border-amber-400 bg-amber-50 p-3 font-semibold text-amber-900">{toMark} still to mark</p>
{/if}

<form method="POST" action="?/price" use:enhance={() => ({ update }) => update({ reset: false })} class="{card} mb-6 space-y-3">
	<h2 class="{h2} mb-0">Price</h2>
	<p class="text-base text-slate-700">
		{data.session.price_cents === null
			? "Each player pays their own rate."
			: `Everyone pays ${formatCents(data.session.price_cents)}.`}
	</p>
	<div class="flex items-end gap-3">
		<label class="flex-1">
			<span class={label}>Price for everyone ($)</span>
			<input
				name="price"
				inputmode="decimal"
				class={input}
				placeholder="Blank = own rate"
				value={data.session.price_cents === null ? '' : (data.session.price_cents / 100).toFixed(2)}
			/>
		</label>
		<button class={btnSecondary}>Save price</button>
	</div>
	<p class="text-base text-slate-600">Only affects people booked from now on. Existing bookings keep their price.</p>
</form>

<section class="{card} mb-6 space-y-3">
	<h2 class="{h2} mb-0">Coaches</h2>
	{#if data.coaches.length}
		<ul class="divide-y divide-slate-200">
			{#each data.coaches as c (c.member_id)}
				<li class="flex items-center justify-between gap-3 py-2">
					<span>
						<span class="font-semibold">{c.name}</span>
						<span class="block text-base text-slate-600">
							{c.minutes / 60} h @ {formatCents(c.hourly_rate_cents)}/h = <span class="font-semibold text-green-800">{formatCents(c.pay_cents)}</span> credited
						</span>
					</span>
					<form method="POST" action="?/removeCoach" use:enhance={confirmRemoveCoach(c.name)}>
						<input type="hidden" name="member_id" value={c.member_id} />
						<button class={btnSecondary} aria-label="Remove {c.name} as coach">Remove</button>
					</form>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-slate-600">No coaches added yet.</p>
	{/if}
	{#if data.coachable.length}
		<form
			method="POST"
			action="?/addCoach"
			class="space-y-3 border-t border-slate-200 pt-3"
			use:enhance={() =>
				({ update, result }) => {
					update();
					if (result.type === 'success') {
						coachId = '';
						coachRate = '';
					}
				}}
		>
			<div class="grid gap-3 sm:grid-cols-[2fr_1fr]">
				<label class="block">
					<span class={label}>Who coached</span>
					<select name="member_id" required class={input} bind:value={coachId} onchange={pickCoach}>
						<option value="">Choose a coach</option>
						{#each data.coachable as m (m.id)}
							<option value={m.id}>{m.full_name}{m.rate_cents ? ` ($${(m.rate_cents / 100).toFixed(2)}/h)` : ''}</option>
						{/each}
					</select>
				</label>
				<label class="block">
					<span class={label}>Rate ($/h)</span>
					<input name="rate" inputmode="decimal" required class={input} bind:value={coachRate} placeholder="e.g. 30" />
				</label>
			</div>
			<p class="text-base text-slate-600">
				Paid for the full session ({hours} h){Number(coachRate) > 0 ? `: ${formatCents(Math.round(Math.round(Number(coachRate) * 100) * hours))}` : ''}, credited to their balance straight away.
			</p>
			<button class="{btnPrimary} w-full">Add coach</button>
		</form>
	{/if}
</section>

<section class="mb-6">
	<h2 class={h2}>Booked</h2>
	<ul class="space-y-3">
		{#each data.roster as b (b.id)}
			<li class={card}>
				<div class="mb-3 flex items-center justify-between gap-2">
					<a href="/coach/members/{b.members?.id}" class="inline-flex min-h-12 items-center font-semibold text-blue-800 underline">{b.name}</a>
					<span class="{chip} {STATUS_TONE[b.status] ?? STATUS_TONE.booked}">{STATUS_LABEL[b.status]}</span>
				</div>
				{#if b.status === 'excused'}
					<p class="text-base text-slate-700">Excused: {b.excuse_reason}</p>
				{:else}
					<div class="grid grid-cols-2 gap-2">
						<form method="POST" action="?/attended" use:enhance>
							<input type="hidden" name="booking_id" value={b.id} />
							<button class="{toggle(b.status === 'attended', 'green')} w-full" aria-pressed={b.status === 'attended'}>
								{b.status === 'attended' ? '✓ ' : ''}Attended
							</button>
						</form>
						<form method="POST" action="?/noShow" use:enhance>
							<input type="hidden" name="booking_id" value={b.id} />
							<button class="{toggle(b.status === 'no_show', 'red')} w-full" aria-pressed={b.status === 'no_show'}>
								{b.status === 'no_show' ? '✗ ' : ''}No-show
							</button>
						</form>
					</div>
					{#if b.status === 'no_show'}
						{#if excusing === b.id}
							<form
								method="POST"
								action="?/excuse"
								class="mt-3 space-y-2"
								use:enhance={() =>
									({ update, result }) => {
										update();
										if (result.type === 'success') excusing = null;
									}}
							>
								<input type="hidden" name="booking_id" value={b.id} />
								<label class="block"><span class={label}>Reason</span><input name="reason" required class={input} /></label>
								<button class="{btnPrimary} w-full">Excuse and waive charge</button>
							</form>
						{:else}
							<button class="{btnSecondary} mt-3 w-full" onclick={() => (excusing = b.id)}>Excuse no-show…</button>
						{/if}
					{/if}
					{#if b.status === 'booked'}
						<form method="POST" action="?/cancel" use:enhance={confirmCancel(b.name)} class="mt-3">
							<input type="hidden" name="booking_id" value={b.id} />
							<button class="{btnDanger} w-full">Cancel booking</button>
						</form>
					{/if}
				{/if}
			</li>
		{:else}
			<li class="text-slate-600">Nobody booked yet.</li>
		{/each}
	</ul>
</section>

{#if data.waitlist.length}
	<section class="mb-6">
		<h2 class={h2}>Waitlist</h2>
		<ol class="space-y-2">
			{#each data.waitlist as b, i (b.id)}
				<li class="{card} flex items-center justify-between gap-3">
					<span><span class="font-semibold">{i + 1}.</span> {b.name}</span>
					<form method="POST" action="?/cancel" use:enhance={confirmCancel(b.name)}>
						<input type="hidden" name="booking_id" value={b.id} />
						<button class={btnSecondary}>Remove</button>
					</form>
				</li>
			{/each}
		</ol>
	</section>
{/if}

<section class="{card} mb-6 space-y-4">
	<h2 class={h2}>Add people</h2>
	{#if data.squadToAdd.length}
		<form method="POST" action="?/addSquad" use:enhance>
			{#each data.squadToAdd as m (m.id)}<input type="hidden" name="member_id" value={m.id} />{/each}
			<button class="{btnPrimary} w-full">Add all of {data.session.squad} ({data.squadToAdd.length})</button>
		</form>
	{/if}
	{#if data.addable.length}
		<form method="POST" action="?/add" use:enhance class="space-y-3">
			<label class="block">
				<span class={label}>Member</span>
				<select name="member_id" required class={input}>
					<option value="">Choose a member</option>
					{#each data.addable as m (m.id)}<option value={m.id}>{m.full_name}</option>{/each}
				</select>
			</label>
			<button class="{btnPrimary} w-full">Add to session</button>
		</form>
	{:else}
		<p class="text-slate-600">Every active member is already on this session.</p>
	{/if}
	<p class="text-base text-slate-600">If the session is full, they go on the waitlist and aren't charged until they get a spot.</p>
</section>

{/if}

{#if data.cancelled.length}
	<section class="mb-6">
		<h2 class={h2}>Cancelled</h2>
		<ul class="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
			{#each data.cancelled as b (b.id)}
				<li class="flex items-center justify-between p-3"><span>{b.name}</span><span class="{chip} {STATUS_TONE[b.status] ?? STATUS_TONE.cancelled}">{STATUS_LABEL[b.status]}</span></li>
			{/each}
		</ul>
	</section>
{/if}

{#if !data.session.cancelled_at}
	<section class="mt-10 mb-6 rounded-xl border border-red-300 bg-white p-4">
		<h2 class="{h2} mb-1">Cancel session</h2>
		<p class="mb-3 text-base text-slate-600">
			Not running this week? Everyone booked gets a full refund, the waitlist is cleared and any coaching pay is reversed.
		</p>
		<form method="POST" action="?/cancelSession" use:enhance={confirmCancelSession} class="space-y-3">
			<label class="block">
				<span class={label}>Reason (optional)</span>
				<input name="reason" class={input} placeholder="e.g. Hall closed" />
			</label>
			<button class="{btnDanger} w-full">Cancel this session</button>
		</form>
	</section>
{/if}
