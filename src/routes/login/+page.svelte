<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let mode = $state<'login' | 'signup'>('login');
	$effect.pre(() => {
		if (form?.mode === 'signup' || form?.mode === 'login') mode = form.mode;
	});

	const input = 'block min-h-12 w-full rounded-lg border-slate-400 text-lg';
</script>

<h1 class="mb-6 text-3xl font-bold">{mode === 'login' ? 'Log in' : 'Sign up'}</h1>

{#if data.confirmError}
	<p class="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-red-800" role="alert">
		That confirmation link didn't work. Try logging in, or sign up again.
	</p>
{/if}

{#if form?.checkEmail}
	<p class="rounded-lg border border-green-300 bg-green-50 p-4 text-green-900" role="status">
		Check {form.email} for a link to finish signing up.
	</p>
{:else}
	<form method="POST" action="?/{mode}" class="space-y-4">
		{#if mode === 'signup'}
			<label class="block">
				<span class="mb-1 block font-semibold">Your name</span>
				<input name="full_name" autocomplete="name" required class={input} value={form?.fullName ?? ''} />
			</label>
		{/if}
		<label class="block">
			<span class="mb-1 block font-semibold">Email</span>
			<input name="email" type="email" autocomplete="email" required class={input} value={form?.email ?? ''} />
		</label>
		<label class="block">
			<span class="mb-1 block font-semibold">Password</span>
			<input
				name="password"
				type="password"
				required
				minlength={mode === 'signup' ? 8 : undefined}
				autocomplete={mode === 'login' ? 'current-password' : 'new-password'}
				class={input}
			/>
		</label>

		{#if form?.message}
			<p class="rounded-lg border border-red-300 bg-red-50 p-3 text-red-800" role="alert">{form.message}</p>
		{/if}

		<button class="min-h-12 w-full rounded-lg bg-blue-700 px-6 font-semibold text-white hover:bg-blue-800">
			{mode === 'login' ? 'Log in' : 'Create account'}
		</button>
	</form>

	<button
		type="button"
		class="mt-6 min-h-12 w-full rounded-lg font-semibold text-blue-700 hover:bg-blue-50"
		onclick={() => (mode = mode === 'login' ? 'signup' : 'login')}
	>
		{mode === 'login' ? 'New here? Sign up' : 'Already have an account? Log in'}
	</button>
{/if}
