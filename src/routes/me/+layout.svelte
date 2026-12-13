<script lang="ts">
	import { page } from '$app/state';
	import { card, h1 } from '#lib/ui.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const tabs = [
		{ href: '/me', label: 'My account' },
		{ href: '/me/book', label: 'Book a session' }
	];
</script>

{#if !data.member}
	<h1 class={h1}>Almost there</h1>
	<div class="{card} space-y-3">
		<p>Your login isn't linked to your player record yet.</p>
		<p>Ask your coach to link it. Once they do, you'll see your balance, history and bookings here, and you can book sessions.</p>
	</div>
{:else}
	<nav aria-label="Member" class="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-900 p-1.5">
		{#each tabs as t (t.href)}
			{@const on = page.url.pathname === t.href}
			<a
				href={t.href}
				aria-current={on ? 'page' : undefined}
				class="min-h-12 rounded-lg px-4 py-3 text-center font-semibold {on
					? 'bg-blue-300 text-slate-900'
					: 'text-slate-200 hover:bg-slate-800'}">{t.label}</a
			>
		{/each}
	</nav>
	{@render children()}
{/if}
