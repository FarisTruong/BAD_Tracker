<script lang="ts">
	import { formatCents, formatSession, formatTime } from '#lib/format.js';
	import { card, h1, h2, stat, statLabel, statValue } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const toMark = $derived(data.unmarked.reduce((n, s) => n + s.toMark, 0));
</script>

<h1 class={h1}>Who owes</h1>

<section class="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
	<div class={stat}>
		<div class={statLabel}>Owed to club</div>
		<div class="{statValue} {data.totalOwed > 0 ? 'text-red-700' : ''}">{formatCents(data.totalOwed)}</div>
	</div>
	<div class={stat}>
		<div class={statLabel}>People owing</div>
		<div class={statValue}>{data.owing.length}</div>
	</div>
	<div class={stat}>
		<div class={statLabel}>Sessions today</div>
		<div class={statValue}>{data.today.length}</div>
	</div>
	<div class={stat}>
		<div class={statLabel}>To mark</div>
		<div class={statValue}>{toMark}</div>
	</div>
</section>

{#if data.unmarked.length}
	<section class="mb-6 rounded-xl bg-amber-50 p-4">
		<h2 class="mb-2 font-display text-lg font-bold text-amber-900">Attendance not marked</h2>
		<ul class="space-y-1">
			{#each data.unmarked as s (s.id)}
				<li>
					<a href="/coach/sessions/{s.id}" class="inline-block min-h-12 py-3 font-semibold text-blue-800 underline">
						{formatSession(s.starts_at)}{s.squad ? ` · ${s.squad}` : ''} ({s.toMark} to mark)
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if data.today.length}
	<section class="mb-6">
		<h2 class={h2}>Today</h2>
		<ul class="space-y-2">
			{#each data.today as s (s.id)}
				<li>
					<a href="/coach/sessions/{s.id}" class="{card} flex items-center justify-between gap-3 hover:bg-slate-50">
						<span class="flex items-center gap-3">
							<span class="font-display font-bold">{formatTime(s.starts_at)}</span>
							{#if s.squad}<span class="font-semibold">{s.squad}</span>{/if}
						</span>
						<span class="text-base text-slate-600">{s.toMark ? `${s.toMark} to mark` : `${s.booked} booked`}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section>
	<h2 class={h2}>Balances owing</h2>
	{#if data.owing.length}
		<ul class="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
			{#each data.owing as o (o.id)}
				<li>
					<a href="/coach/members/{o.id}" class="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
						<span class="font-semibold">{o.name}</span>
						<span class="font-semibold whitespace-nowrap text-red-800">owes {formatCents(o.cents)}</span>
					</a>
				</li>
			{/each}
		</ul>
		<p class="mt-3 text-base text-slate-600">Tap someone to record a payment.</p>
	{:else}
		<p class="rounded-xl border border-green-300 bg-green-50 p-4 font-semibold text-green-900">Nobody owes anything. ✓</p>
	{/if}
</section>
