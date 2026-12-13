<script lang="ts">
	import { describeBalance } from '#lib/format.js';

	let { cents, size = 'base' }: { cents: number; size?: 'base' | 'large' } = $props();
	const b = $derived(describeBalance(cents));
	const tone = {
		owes: 'bg-red-50 text-red-900 border-red-300',
		credit: 'bg-green-50 text-green-900 border-green-300',
		clear: 'bg-slate-50 text-slate-700 border-slate-300'
	};
	const big = {
		owes: 'text-red-300',
		credit: 'text-blue-300',
		clear: 'text-white'
	};
</script>

{#if size === 'large'}
	<div class="rounded-2xl bg-slate-900 px-5 py-4 text-white">
		<div class="text-sm font-medium text-slate-300">Balance</div>
		<div class="mt-1 font-display text-3xl font-bold {big[b.tone]}">{b.text}</div>
	</div>
{:else}
	<span class="inline-block rounded-full border px-3 py-1 font-semibold whitespace-nowrap {tone[b.tone]}">
		{b.text}
	</span>
{/if}
