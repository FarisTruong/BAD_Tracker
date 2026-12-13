<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const links = [
		{ href: '/coach', label: 'Owes' },
		{ href: '/coach/sessions', label: 'Sessions' },
		{ href: '/coach/members', label: 'Members' },
		{ href: '/coach/squads', label: 'Squads' },
		{ href: '/coach/schedule', label: 'Schedule' }
	];
	const current = (href: string) =>
		href === '/coach' ? page.url.pathname === '/coach' : page.url.pathname.startsWith(href);
</script>

<!-- Phone: fixed tab bar at the bottom. Tablet and up: pill tabs above the page. -->
<nav
	aria-label="Coach"
	class="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:static md:mb-6 md:border-0 md:bg-transparent md:pb-0"
>
	<ul class="mx-auto grid max-w-3xl grid-cols-5 md:flex md:gap-1 md:rounded-xl md:bg-slate-900 md:p-1.5">
		{#each links as l (l.href)}
			{@const on = current(l.href)}
			<li class="md:flex-1">
				<a
					href={l.href}
					aria-current={on ? 'page' : undefined}
					class="flex min-h-16 items-center justify-center px-1 text-base font-semibold md:min-h-11 md:rounded-lg {on
						? 'border-t-4 border-blue-700 text-blue-800 md:border-0 md:bg-blue-300 md:text-slate-900'
						: 'border-t-4 border-transparent text-slate-600 md:border-0 md:text-slate-200 md:hover:bg-slate-800'}"
				>
					{l.label}
				</a>
			</li>
		{/each}
	</ul>
</nav>

<div class="pb-24 md:pb-0">
	{@render children()}
</div>
