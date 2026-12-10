<script lang="ts" generics="T">
	// I-312, I-326: how a view draws a resource (data.svelte.ts): its error as an alert, Loading as a
	// status until the first answer (or its stored seed) arrives, then the view's own content.
	import type { Snippet } from 'svelte';
	import type { Resource } from './data.svelte';

	let {
		r,
		loading = 'Loading…',
		children
	}: { r: Resource<T>; loading?: string; children: Snippet<[T]> } = $props();
</script>

{#if r.error}<p class="error" role="alert">{r.error}</p>{/if}
{#if r.value !== undefined}
	{@render children(r.value)}
{:else if !r.error}
	<p class="empty" role="status">{loading}</p>
{/if}
