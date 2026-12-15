<script lang="ts">
	import { formatCents, formatDay, formatTime } from '#lib/format.js';
	import { card, h1 } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const days = $derived.by(() => {
		const groups: { day: string; sessions: typeof data.sessions }[] = [];
		for (const s of data.sessions) {
			const day = formatDay(s.starts_at);
			if (groups.at(-1)?.day !== day) groups.push({ day, sessions: [] });
			groups.at(-1)!.sessions.push(s);
		}
		return groups;
	});
</script>

<h1 class={h1}>Sessions</h1>
<nav class="mb-6 grid grid-cols-2 gap-2" aria-label="Which sessions">
	<a href="/coach/sessions" aria-current={!data.past ? 'page' : undefined}
		class="min-h-12 rounded-lg border px-4 py-3 text-center font-semibold {!data.past ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-400 bg-white'}">Upcoming</a>
	<a href="/coach/sessions?show=past" aria-current={data.past ? 'page' : undefined}
		class="min-h-12 rounded-lg border px-4 py-3 text-center font-semibold {data.past ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-400 bg-white'}">Past 4 weeks</a>
</nav>

{#each days as group (group.day)}
	<h2 class="mt-6 mb-2 text-lg font-bold text-slate-700">{group.day}</h2>
	<ul class="space-y-2">
		{#each group.sessions as s (s.id)}
			<li>
				<a href="/coach/sessions/{s.id}" class="{card} flex items-center justify-between gap-3 hover:bg-slate-50">
					<span>
						<span class="block font-semibold">{formatTime(s.starts_at)} – {formatTime(s.ends_at)}</span>
						<span class="block text-base text-slate-600">{[s.squad, s.location].filter(Boolean).join(' · ') || 'Session'}</span>
						{#if s.price_cents !== null}<span class="block text-base font-semibold">Everyone {formatCents(s.price_cents)}</span>{/if}
					</span>
					{#if s.cancelled}
						<span class="rounded-full bg-red-100 px-3 py-1 text-sm font-semibold text-red-900">Cancelled</span>
					{:else}
					<span class="text-right text-base">
						<span class="block font-semibold">{s.taken}/{s.capacity} booked</span>
						{#if s.waitlist}<span class="block">{s.waitlist} waiting</span>{/if}
						{#if s.toMark}<span class="block font-semibold text-amber-800">{s.toMark} to mark</span>{/if}
					</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
{:else}
	<p class="text-slate-600">
		No sessions here. Create them from the <a href="/coach/schedule" class="inline-flex min-h-12 items-center font-semibold text-blue-700 underline">weekly schedule</a>.
	</p>
{/each}
