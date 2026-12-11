<script lang="ts">
	import { describeBalance } from '#lib/format.js';

	let { cents, size = 'base' }: { cents: number; size?: 'base' | 'large' } = $props();
	const b = $derived(describeBalance(cents));
	const tone = {
		owes: 'bg-red-50 text-red-900 border-red-300',
		credit: 'bg-green-50 text-green-900 border-green-300',
		clear: 'bg-slate-50 text-slate-700 border-slate-300'
	};
</script>

<span
	class="inline-block rounded-lg border px-2 py-1 font-semibold whitespace-nowrap {tone[b.tone]}"
	class:text-2xl={size === 'large'}
>
	{b.text}
</span>
