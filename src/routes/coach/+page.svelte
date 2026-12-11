<script lang="ts">
	import { formatCents, formatSession, formatTime } from '#lib/format.js';
	import { card, h1, h2 } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<h1 class={h1}>Who owes</h1>

{#if data.today.length}
	<section class="mb-6">
		<h2 class={h2}>Today</h2>
		<ul class="space-y-2">
			{#each data.today as s (s.id)}
				<li>
					<a href="/coach/sessions/{s.id}" class="{card} flex justify-between gap-3 hover:bg-slate-50">
						<span class="font-semibold">{formatTime(s.starts_at)}{s.squad ? ` · ${s.squad}` : ''}</span>
						<span>{s.toMark ? `${s.toMark} to mark` : `${s.booked} booked`}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if data.unmarked.length}
	<section class="mb-6 rounded-xl border border-amber-400 bg-amber-50 p-4">
		<h2 class="mb-2 text-lg font-bold text-amber-900">Attendance not marked</h2>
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

<section>
	{#if data.owing.length}
		<p class="mb-3 text-lg">
			<span class="font-bold">{formatCents(data.totalOwed)}</span> owed by {data.owing.length}
			{data.owing.length === 1 ? 'person' : 'people'}
		</p>
		<ul class="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
			{#each data.owing as o (o.id)}
				<li>
					<a href="/coach/members/{o.id}" class="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
						<span class="font-semibold">{o.name}</span>
						<span class="font-semibold whitespace-nowrap text-red-900">owes {formatCents(o.cents)}</span>
					</a>
				</li>
			{/each}
		</ul>
		<p class="mt-3 text-base text-slate-600">Tap someone to record a payment.</p>
	{:else}
		<p class="rounded-xl border border-green-300 bg-green-50 p-4 font-semibold text-green-900">Nobody owes anything. ✓</p>
	{/if}
</section>
