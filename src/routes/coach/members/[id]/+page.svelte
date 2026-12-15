<script lang="ts">
	import { enhance } from '$app/forms';
	import Balance from '#lib/components/Balance.svelte';
	import Flash from '#lib/components/Flash.svelte';
	import { formatCents, formatDate, formatSession } from '#lib/format.js';
	import { btnDanger, btnPrimary, btnSecondary, card, h1, h2, input, label } from '#lib/ui.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let panel = $state<'payment' | 'credit' | null>(null);
	let creditNote = $state('');

	const TYPE_LABEL = { charge: 'Session', payment: 'Payment', credit: 'Credit', adjustment: 'Adjustment' } as const;

	const done = () =>
		({ update, result }: { update: () => Promise<void>; result: { type: string } }) => {
			update();
			if (result.type === 'success') panel = null;
		};
</script>

<a href="/coach/members" class="mb-2 inline-block min-h-12 py-3 font-semibold text-blue-700">← Members</a>
<h1 class={h1}>{data.member.full_name}</h1>
{#if !data.member.active}<p class="mb-2 font-semibold text-slate-600">Inactive</p>{/if}

<div class="mb-4"><Balance cents={data.balance_cents} size="large" /></div>

{#if data.unpaid.items.length}
	<details class="{card} mb-4">
		<summary class="flex min-h-12 cursor-pointer items-center justify-between gap-3 font-semibold">
			<span>
				{data.unpaid.sessions}
				{data.unpaid.sessions === 1 ? 'session' : 'sessions'} unpaid{data.unpaid.items.length > data.unpaid.sessions
					? ` + ${data.unpaid.items.length - data.unpaid.sessions} other`
					: ''}
			</span>
			<span class="text-red-800">{formatCents(data.unpaid.total_cents)}</span>
		</summary>
		<ul class="mt-2 divide-y divide-slate-200 border-t border-slate-200">
			{#each data.unpaid.items as u (u.key)}
				<li class="flex items-center justify-between gap-3 py-2 text-base">
					<span>
						<span class="font-semibold">{u.isSession ? formatSession(u.when) : formatDate(u.when)}</span>
						{#if u.label}<span class="text-slate-600"> · {u.label}</span>{/if}
					</span>
					<span class="text-right whitespace-nowrap">
						<span class="font-semibold">{formatCents(u.owing_cents)}</span>
						{#if u.owing_cents < u.cost_cents}
							<span class="block text-sm text-slate-600">of {formatCents(u.cost_cents)}, part paid</span>
						{/if}
					</span>
				</li>
			{/each}
		</ul>
		<p class="mt-2 text-sm text-slate-600">Payments and credits pay off the oldest sessions first.</p>
	</details>
{/if}
<Flash ok={form?.ok} error={form?.error} />

<div class="mb-6 grid grid-cols-2 gap-3">
	<button class={btnPrimary} onclick={() => (panel = panel === 'payment' ? null : 'payment')}>Record payment</button>
	<button class={btnSecondary} onclick={() => (panel = panel === 'credit' ? null : 'credit')}>Post credit</button>
</div>

{#if panel === 'payment'}
	<form method="POST" action="?/payment" use:enhance={done} class="{card} mb-6 space-y-4">
		<h2 class={h2}>Record payment</h2>
		<label class="block">
			<span class={label}>Amount ($)</span>
			<input name="amount" inputmode="decimal" required class={input} placeholder="e.g. 80" />
		</label>
		<fieldset>
			<legend class={label}>Paid by</legend>
			<div class="grid grid-cols-2 gap-3">
				<label class="{btnSecondary} gap-2 has-checked:border-blue-700 has-checked:bg-blue-50">
					<input type="radio" name="method" value="cash" required class="size-5" /> Cash
				</label>
				<label class="{btnSecondary} gap-2 has-checked:border-blue-700 has-checked:bg-blue-50">
					<input type="radio" name="method" value="transfer" class="size-5" /> Bank transfer
				</label>
			</div>
		</fieldset>
		<label class="block"><span class={label}>Note (optional)</span><input name="note" class={input} /></label>
		<button class="{btnPrimary} w-full">Save payment</button>
	</form>
{:else if panel === 'credit'}
	<form method="POST" action="?/credit" use:enhance={done} class="{card} mb-6 space-y-4">
		<h2 class={h2}>Post credit</h2>
		<p class="text-base text-slate-600">Takes the amount off what they owe, e.g. coaching pay or food they bought for you.</p>
		<label class="block">
			<span class={label}>Amount ($)</span>
			<input name="amount" inputmode="decimal" required class={input} placeholder="e.g. 16.67" />
		</label>
		<fieldset>
			<legend class={label}>What it's for</legend>
			<div class="mb-2 grid grid-cols-3 gap-2">
				{#each ['Food for coach', 'Coaching', 'Other'] as kind (kind)}
					<button type="button" class={btnSecondary} onclick={() => (creditNote = kind === 'Other' ? '' : `${kind}: `)}>{kind}</button>
				{/each}
			</div>
			<input name="note" required class={input} placeholder="e.g. Food for coach: lunch at nationals" bind:value={creditNote} aria-label="What it's for" />
		</fieldset>
		<button class="{btnPrimary} w-full">Save credit</button>
	</form>
{/if}

{#if data.coached.length}
	<section class="mb-8">
		<h2 class={h2}>Coaching</h2>
		<ul class="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
			{#each data.coached as c (c.session_id)}
				<li class="flex items-center justify-between gap-3 p-3">
					<a href="/coach/sessions/{c.session_id}" class="font-semibold text-blue-800 underline">
						{formatSession(c.starts_at)}{c.squad ? ` · ${c.squad}` : ''}
					</a>
					<span class="text-right whitespace-nowrap">
						<span class="font-semibold text-green-800">{formatCents(c.pay_cents)}</span>
						<span class="block text-sm text-slate-600">{c.minutes / 60} h @ {formatCents(c.hourly_rate_cents)}/h</span>
					</span>
				</li>
			{/each}
		</ul>
		<p class="mt-2 text-base text-slate-600">Already taken off their balance as credits.</p>
	</section>
{/if}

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
						recorded {formatDate(e.created_at)}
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
</section>

<section class="{card} mb-6">
	<h2 class={h2}>Pricing</h2>
	<form method="POST" action="?/pricing" use:enhance class="space-y-4">
		<label class="block">
			<span class={label}>Rate per session ($)</span>
			<input
				name="rate"
				inputmode="decimal"
				required
				class={input}
				value={data.pricing ? (data.pricing.rate_cents / 100).toFixed(2) : ''}
			/>
		</label>
		<label class="block">
			<span class={label}>Coaching rate ($ per hour)</span>
			<input
				name="coaching_rate"
				inputmode="decimal"
				class={input}
				placeholder="Leave blank if they don't coach"
				value={data.pricing?.coaching_rate_cents ? (data.pricing.coaching_rate_cents / 100).toFixed(2) : ''}
			/>
			<span class="mt-1 block text-base text-slate-600">Their usual rate. You can change it for a single session when adding them as a coach.</span>
		</label>
		<label class="flex min-h-12 items-center gap-3">
			<input type="checkbox" name="weekly_deal" checked={data.pricing?.weekly_deal ?? false} class="size-6 rounded" />
			<span>4-for-5 weekly deal (all 4 weekday sessions attended → Saturday free)</span>
		</label>
		<button class={btnPrimary}>Save pricing</button>
	</form>
</section>

<section class="{card} mb-6">
	<h2 class={h2}>Details</h2>
	<form method="POST" action="?/details" use:enhance class="space-y-4">
		<label class="block"><span class={label}>Name</span><input name="full_name" required class={input} value={data.member.full_name} /></label>
		<label class="block"><span class={label}>Phone</span><input name="phone" type="tel" class={input} value={data.member.phone ?? ''} /></label>
		<button class={btnPrimary}>Save details</button>
	</form>
</section>

<section class="{card} mb-6">
	<h2 class={h2}>Squads</h2>
	{#if data.allSquads.length}
		{@const inSquad = new Set(data.squads.map((s) => s.id))}
		<form method="POST" action="?/squads" use:enhance={() => ({ update }) => update({ reset: false })} class="space-y-4">
			<fieldset>
				<legend class="mb-2 text-base text-slate-600">Tick every squad they train with.</legend>
				<div class="grid gap-2 sm:grid-cols-2">
					{#each data.allSquads as sq (sq.id)}
						<label class="flex min-h-12 items-center gap-3 rounded-lg border border-slate-200 px-3">
							<input type="checkbox" name="squad_id" value={sq.id} checked={inSquad.has(sq.id)} class="size-6 rounded text-blue-700" />
							<span class="font-semibold">{sq.name}</span>
						</label>
					{/each}
				</div>
			</fieldset>
			<button class={btnPrimary}>Save squads</button>
		</form>
	{:else}
		<p class="text-slate-600">No squads yet. <a href="/coach/squads" class="font-semibold text-blue-700 underline">Create one</a>.</p>
	{/if}
</section>

<section class="{card} mb-6">
	<h2 class={h2}>Login</h2>
	{#if data.member.user_id}
		<p class="mb-3">Linked to {data.linkedProfile?.email ?? 'an account'}.</p>
		<form method="POST" action="?/unlink" use:enhance>
			<button class={btnDanger}>Unlink account</button>
		</form>
	{:else if data.unlinkedProfiles.length}
		<form method="POST" action="?/link" use:enhance class="space-y-4">
			<label class="block">
				<span class={label}>Link a sign-up to this member</span>
				<select name="user_id" required class={input}>
					<option value="">Choose an account</option>
					{#each data.unlinkedProfiles as p (p.user_id)}
						<option value={p.user_id}>{p.full_name ? `${p.full_name} — ` : ''}{p.email}</option>
					{/each}
				</select>
			</label>
			<button class={btnPrimary}>Link account</button>
		</form>
	{:else}
		<p class="text-slate-600">No login. When they sign up on the website, you can link their account here.</p>
	{/if}
</section>

<form method="POST" action="?/active" use:enhance class="mb-8">
	<input type="hidden" name="active" value={String(!data.member.active)} />
	<button class={data.member.active ? btnDanger : btnSecondary}>
		{data.member.active ? 'Deactivate member' : 'Reactivate member'}
	</button>
</form>
