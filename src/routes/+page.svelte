<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#if !data.user}
	<h1 class="mb-4 text-3xl font-bold">Badminton Coach Tracker</h1>
	<p class="mb-6">Log in to book sessions and see your balance.</p>
	<a href="/login" class="inline-flex min-h-12 items-center rounded-lg bg-blue-700 px-6 font-semibold text-white">
		Log in or sign up
	</a>
{:else if data.role === 'coach'}
	<h1 class="mb-4 text-3xl font-bold">Hi Coach</h1>
	<a href="/coach" class="inline-flex min-h-12 items-center rounded-lg bg-blue-700 px-6 font-semibold text-white">
		Go to coach screens
	</a>
{:else}
	<h1 class="mb-4 text-3xl font-bold">You're logged in</h1>
	<p>Signed in as {data.user.email}. Booking and your balance are coming soon.</p>
{/if}
