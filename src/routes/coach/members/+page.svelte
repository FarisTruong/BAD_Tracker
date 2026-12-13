<script lang="ts">
	import { enhance } from '$app/forms';
	import Balance from '#lib/components/Balance.svelte';
	import Flash from '#lib/components/Flash.svelte';
	import { formatCents } from '#lib/format.js';
	import { btnPrimary, btnSecondary, card, h1, h2, input, label } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let search = $state('');
	let showInactive = $state(false);
	let adding = $state(false);

	const shown = $derived(
		data.members.filter(
			(m) => (showInactive || m.active) && m.full_name.toLowerCase().includes(search.trim().toLowerCase())
		)
	);
</script>

<h1 class={h1}>Members</h1>
<Flash ok={form?.ok} error={form?.error} />

{#if adding}
	<form
		method="POST"
		action="?/create"
		class="{card} mb-6 space-y-4"
		use:enhance={() =>
			({ update, result }) => {
				update();
				if (result.type === 'success') adding = false;
			}}
	>
		<h2 class={h2}>New member</h2>
		<label class="block"><span class={label}>Name</span><input name="full_name" required class={input} /></label>
		<label class="block"><span class={label}>Phone (optional)</span><input name="phone" type="tel" class={input} /></label>
		<label class="block">
			<span class={label}>Rate per session ($)</span>
			<input name="rate" inputmode="decimal" required placeholder="20" class={input} />
		</label>
		<label class="flex min-h-12 items-center gap-3">
			<input type="checkbox" name="weekly_deal" class="size-6 rounded" />
			<span>On the 4-for-5 weekly deal</span>
		</label>
		{#if data.squads.length}
			<fieldset>
				<legend class={label}>Squads (tick all that apply)</legend>
				<div class="grid gap-2 sm:grid-cols-2">
					{#each data.squads as sq (sq.id)}
						<label class="flex min-h-12 items-center gap-3 rounded-lg border border-slate-200 px-3">
							<input type="checkbox" name="squad_id" value={sq.id} class="size-6 rounded text-blue-700" />
							<span class="font-semibold">{sq.name}</span>
						</label>
					{/each}
				</div>
			</fieldset>
		{/if}
		<p class="text-base text-slate-600">No login needed. If they sign up later, link their account on their page.</p>
		<div class="flex gap-3">
			<button class={btnPrimary}>Add member</button>
			<button type="button" class={btnSecondary} onclick={() => (adding = false)}>Cancel</button>
		</div>
	</form>
{:else}
	<button class="{btnPrimary} mb-6 w-full" onclick={() => (adding = true)}>+ Add member</button>
{/if}

<label class="mb-2 block">
	<span class="sr-only">Search members</span>
	<input type="search" bind:value={search} placeholder="Search by name" class={input} />
</label>
<label class="mb-4 flex min-h-12 items-center gap-3">
	<input type="checkbox" bind:checked={showInactive} class="size-6 rounded" />
	<span>Show inactive members</span>
</label>

<ul class="space-y-2">
	{#each shown as m (m.id)}
		<li>
			<a href="/coach/members/{m.id}" class="{card} flex items-center justify-between gap-3 hover:bg-slate-50">
				<span>
					<span class="block font-semibold">{m.full_name}</span>
					<span class="block text-base text-slate-600">
						{m.rate_cents === null ? 'No rate set' : `${formatCents(m.rate_cents)} a session`}
						{#if m.weekly_deal}· 4-for-5{/if}
						{#if !m.user_id}· no login{/if}
						{#if !m.active}· inactive{/if}
					</span>
				</span>
				<Balance cents={m.balance_cents} />
			</a>
		</li>
	{:else}
		<li class="text-slate-600">No members found.</li>
	{/each}
</ul>
