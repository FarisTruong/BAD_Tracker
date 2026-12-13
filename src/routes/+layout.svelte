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

<div class="min-h-dvh bg-slate-50 font-sans text-lg text-slate-900">
	<header class="bg-slate-900 text-slate-100">
		<div class="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-2">
			<a href="/" class="inline-flex min-h-12 items-center gap-2 font-display text-xl font-bold text-white">
				<svg
					width="26"
					height="26"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					class="text-blue-300"
					aria-hidden="true"
				>
					<circle cx="12" cy="18" r="3" />
					<path d="M10 16 6 4M12 15V3M14 16l4-12M8 9h8" />
				</svg>
				Badminton Tracker
			</a>
			{#if data.user}
				<form method="POST" action="/logout">
					<button class="min-h-12 rounded-lg px-4 font-semibold text-slate-200 hover:bg-slate-800">Log out</button>
				</form>
			{:else}
				<a href="/login" class="inline-flex min-h-12 items-center rounded-lg px-4 font-semibold text-blue-300 hover:bg-slate-800"
					>Log in</a
				>
			{/if}
		</div>
	</header>
	<main class="mx-auto max-w-3xl p-4 md:py-8">
		{@render children()}
	</main>
</div>
