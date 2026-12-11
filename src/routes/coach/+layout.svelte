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

<div class="pb-24">
	{@render children()}
</div>

<nav
	aria-label="Coach"
	class="fixed inset-x-0 bottom-0 z-10 border-t border-slate-300 bg-white pb-[env(safe-area-inset-bottom)]"
>
	<ul class="mx-auto grid max-w-2xl grid-cols-5">
		{#each links as l (l.href)}
			<li>
				<a
					href={l.href}
					aria-current={current(l.href) ? 'page' : undefined}
					class="flex min-h-16 items-center justify-center px-1 text-base font-semibold {current(l.href)
						? 'border-t-4 border-blue-700 text-blue-800'
						: 'border-t-4 border-transparent text-slate-700'}"
				>
					{l.label}
				</a>
			</li>
		{/each}
	</ul>
</nav>
