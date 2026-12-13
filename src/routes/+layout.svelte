<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Badminton Coach Tracker</title>
</svelte:head>

<div class="min-h-dvh bg-slate-50 text-lg text-slate-900">
	<header class="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3">
		<a href="/" class="inline-flex min-h-12 items-center text-xl font-bold">Badminton Tracker</a>
		{#if data.user}
			<form method="POST" action="/logout">
				<button class="min-h-12 rounded-lg px-4 font-semibold text-slate-700 hover:bg-slate-100">
					Log out
				</button>
			</form>
		{:else}
			<a href="/login" class="inline-flex min-h-12 items-center rounded-lg px-4 font-semibold text-blue-700">Log in</a>
		{/if}
	</header>
	<main class="mx-auto max-w-2xl p-4">
		{@render children()}
	</main>
</div>
