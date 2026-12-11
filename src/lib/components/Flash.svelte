<script lang="ts">
	let { ok, error }: { ok?: string | null; error?: string | null } = $props();
</script>

{#if ok}
	<p class="mb-4 rounded-lg border border-green-400 bg-green-50 p-3 font-semibold text-green-900" role="status">
		✓ {ok}
	</p>
{/if}
{#if error}
	<p class="mb-4 rounded-lg border border-red-400 bg-red-50 p-3 font-semibold text-red-900" role="alert">{error}</p>
{/if}
