<script lang="ts">
	import { enhance } from '$app/forms';
	import Flash from '#lib/components/Flash.svelte';
	import { btnPrimary, card, h1, input } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<h1 class={h1}>Squads</h1>
<Flash ok={form?.ok} error={form?.error} />

<form method="POST" action="?/create" use:enhance class="mb-6 flex gap-3">
	<label class="flex-1"><span class="sr-only">New squad name</span><input name="name" required placeholder="New squad name" class={input} /></label>
	<button class={btnPrimary}>Add</button>
</form>

<ul class="space-y-2">
	{#each data.squads as s (s.id)}
		<li>
			<a href="/coach/squads/{s.id}" class="{card} flex justify-between hover:bg-slate-50">
				<span class="font-semibold">{s.name}</span>
				<span class="text-slate-600">{s.count} {s.count === 1 ? 'member' : 'members'}</span>
			</a>
		</li>
	{:else}
		<li class="text-slate-600">No squads yet.</li>
	{/each}
</ul>
