<script lang="ts">
	import { enhance } from '$app/forms';
	import Flash from '#lib/components/Flash.svelte';
	import { btnDanger, btnPrimary, btnSecondary, card, h1, h2, input, label } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<a href="/coach/squads" class="mb-2 inline-block min-h-12 py-3 font-semibold text-blue-700">← Squads</a>
<h1 class={h1}>{data.squad.name}</h1>
<Flash ok={form?.ok} error={form?.error} />

<section class="mb-6">
	<h2 class={h2}>Members ({data.members.length})</h2>
	<ul class="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
		{#each data.members as m (m.id)}
			<li class="flex items-center justify-between gap-3 p-3">
				<a href="/coach/members/{m.id}" class="inline-flex min-h-12 items-center font-semibold text-blue-800 underline">{m.full_name}</a>
				<form method="POST" action="?/remove" use:enhance>
					<input type="hidden" name="member_id" value={m.id} />
					<button class={btnSecondary} aria-label="Remove {m.full_name} from squad">Remove</button>
				</form>
			</li>
		{:else}
			<li class="p-3 text-slate-600">Nobody in this squad yet.</li>
		{/each}
	</ul>
</section>

{#if data.others.length}
	<form method="POST" action="?/add" use:enhance class="{card} mb-6 space-y-3">
		<label class="block">
			<span class={label}>Add a member</span>
			<select name="member_id" required class={input}>
				<option value="">Choose a member</option>
				{#each data.others as m (m.id)}<option value={m.id}>{m.full_name}</option>{/each}
			</select>
		</label>
		<button class={btnPrimary}>Add to squad</button>
	</form>
{/if}

<form method="POST" action="?/rename" use:enhance class="{card} mb-6 space-y-3">
	<label class="block"><span class={label}>Squad name</span><input name="name" required value={data.squad.name} class={input} /></label>
	<button class={btnPrimary}>Rename</button>
</form>

<form
	method="POST"
	action="?/delete"
	use:enhance={({ cancel }) => {
		if (!confirm(`Delete squad "${data.squad.name}"? Its sessions are kept.`)) cancel();
	}}
>
	<button class={btnDanger}>Delete squad</button>
</form>
