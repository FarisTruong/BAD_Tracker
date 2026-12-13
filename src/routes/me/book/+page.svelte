<script lang="ts">
	import { enhance } from '$app/forms';
	import Flash from '#lib/components/Flash.svelte';
	import { formatCents, formatDay, formatTime } from '#lib/format.js';
	import { btnPrimary, btnSecondary, card, h1 } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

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

<h1 class={h1}>Book a session</h1>
<Flash ok={form?.ok} error={form?.error} />

{#each days as group (group.day)}
	<h2 class="mt-6 mb-2 text-lg font-bold text-slate-700">{group.day}</h2>
	<ul class="space-y-3">
		{#each group.sessions as s (s.id)}
			<li class="{card} space-y-3">
				<div class="flex items-start justify-between gap-3">
					<div>
						<div class="font-semibold">{formatTime(s.starts_at)} – {formatTime(s.ends_at)}</div>
						{#if s.where}<div class="text-base text-slate-600">{s.where}</div>{/if}
						{#if s.price_cents !== null}<div class="text-base font-semibold">{formatCents(s.price_cents)} for everyone</div>{/if}
					</div>
					<div class="text-right text-base font-semibold">
						{#if s.spotsLeft > 0}
							{s.spotsLeft} {s.spotsLeft === 1 ? 'spot' : 'spots'} left
						{:else}
							Full{s.waiting ? `, ${s.waiting} waiting` : ''}
						{/if}
					</div>
				</div>
				{#if s.mine}
					<p class="rounded-lg border border-green-300 bg-green-50 p-2 font-semibold text-green-900">
						{s.mine.status === 'waitlisted' ? `You're number ${s.mine.waitlist_position} on the waitlist` : "✓ You're booked"}
						<a href="/me" class="ml-1 inline-flex min-h-12 items-center px-2 underline">Manage</a>
					</p>
				{:else}
					<form method="POST" action="?/book" use:enhance>
						<input type="hidden" name="session_id" value={s.id} />
						<button class="{s.spotsLeft > 0 ? btnPrimary : btnSecondary} w-full">
							{s.spotsLeft > 0 ? 'Book' : 'Join waitlist'}
						</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<p class="text-slate-600">No sessions in the next 3 weeks yet. Check back soon.</p>
{/each}
