<script lang="ts">
	import { enhance } from '$app/forms';
	import Flash from '#lib/components/Flash.svelte';
	import { formatCents, formatClock, formatDay, WEEKDAY_NAMES } from '#lib/format.js';
	import { btnDanger, btnPrimary, btnSecondary, card, h1, h2, input, label } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let adding = $state(false);
	const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date());
	const confirmDeleteSeries = ({ cancel }: { cancel: () => void }) => {
		if (!confirm('Delete this weekly session? Its upcoming sessions with nobody booked are deleted too. Past sessions with bookings are kept.'))
			cancel();
	};
</script>

<h1 class={h1}>Weekly schedule</h1>
<p class="mb-4 text-base text-slate-600">Set up each regular weekly session once, then create its dates ahead of time.</p>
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
		<h2 class={h2}>New weekly session</h2>
		<label class="block">
			<span class={label}>Day</span>
			<select name="weekday" required class={input}>
				{#each WEEKDAY_NAMES.slice(1) as day, i (day)}<option value={i + 1}>{day}</option>{/each}
			</select>
		</label>
		<div class="grid grid-cols-2 gap-3">
			<label class="block"><span class={label}>Starts</span><input name="start_time" type="time" required class={input} /></label>
			<label class="block"><span class={label}>Ends</span><input name="end_time" type="time" required class={input} /></label>
		</div>
		<label class="block"><span class={label}>Spots</span><input name="capacity" type="number" min="1" required class={input} /></label>
		<label class="block"><span class={label}>Location (optional)</span><input name="location" class={input} /></label>
		<label class="block">
			<span class={label}>Price for everyone ($, optional)</span>
			<input name="price" inputmode="decimal" class={input} placeholder="Blank = each player's own rate" />
			<span class="mt-1 block text-base text-slate-600">For sessions like Friday night where everyone pays the same.</span>
		</label>
		<label class="block">
			<span class={label}>Squad (optional)</span>
			<select name="squad_id" class={input}>
				<option value="">No squad</option>
				{#each data.squads as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
			</select>
		</label>
		<div class="flex gap-3">
			<button class={btnPrimary}>Add weekly session</button>
			<button type="button" class={btnSecondary} onclick={() => (adding = false)}>Cancel</button>
		</div>
	</form>
{:else}
	<button class="{btnPrimary} mb-6 w-full" onclick={() => (adding = true)}>+ Add weekly session</button>
{/if}

<ul class="space-y-3">
	{#each data.series as s (s.id)}
		<li class="{card} space-y-3" class:opacity-70={!s.active}>
			<div>
				<div class="font-semibold">
					{WEEKDAY_NAMES[s.weekday]}s, {formatClock(s.start_time)} – {formatClock(s.end_time)}
					{#if !s.active}<span class="text-slate-600">(paused)</span>{/if}
				</div>
				<div class="text-base text-slate-600">
					{s.capacity} spots{s.location ? ` · ${s.location}` : ''}{s.squads ? ` · ${s.squads.name}` : ''}
					· {s.price_cents === null ? "each player's own rate" : `everyone pays ${formatCents(s.price_cents)}`}
				</div>
				<div class="text-base">
					{s.last_session ? `Sessions created up to ${formatDay(s.last_session)}` : 'No upcoming sessions created'}
				</div>
			</div>
			{#if s.active}
				<form method="POST" action="?/generate" use:enhance class="space-y-3">
					<input type="hidden" name="series_id" value={s.id} />
					<div class="grid grid-cols-2 gap-3">
						<label class="block"><span class={label}>From</span><input name="from" type="date" value={today} class={input} /></label>
						<label class="block"><span class={label}>Weeks</span><input name="weeks" type="number" min="1" max="52" value="8" class={input} /></label>
					</div>
					<button class="{btnPrimary} w-full">Create sessions</button>
					<p class="text-base text-slate-600">Pick an earlier date to fill in sessions that already happened.</p>
				</form>
			{/if}
			<form method="POST" action="?/spots" use:enhance={() => ({ update }) => update({ reset: false })} class="flex items-end gap-3">
				<input type="hidden" name="series_id" value={s.id} />
				<label class="flex-1">
					<span class={label}>Spots</span>
					<input name="capacity" type="number" min="1" max="200" required class={input} value={s.capacity} />
				</label>
				<button class={btnSecondary}>Save spots</button>
			</form>
			<form method="POST" action="?/price" use:enhance={() => ({ update }) => update({ reset: false })} class="flex items-end gap-3">
				<input type="hidden" name="series_id" value={s.id} />
				<label class="flex-1">
					<span class={label}>Price for everyone ($)</span>
					<input
						name="price"
						inputmode="decimal"
						class={input}
						placeholder="Blank = own rate"
						value={s.price_cents === null ? '' : (s.price_cents / 100).toFixed(2)}
					/>
				</label>
				<button class={btnSecondary}>Save price</button>
			</form>
			<div class="grid grid-cols-2 gap-3">
				<form method="POST" action="?/toggle" use:enhance>
					<input type="hidden" name="series_id" value={s.id} />
					<input type="hidden" name="active" value={String(!s.active)} />
					<button class="{btnSecondary} w-full">{s.active ? 'Pause' : 'Turn back on'}</button>
				</form>
				<form method="POST" action="?/deleteSeries" use:enhance={confirmDeleteSeries}>
					<input type="hidden" name="series_id" value={s.id} />
					<button class="{btnDanger} w-full">Delete</button>
				</form>
			</div>
		</li>
	{:else}
		<li class="text-slate-600">No weekly sessions yet.</li>
	{/each}
</ul>
