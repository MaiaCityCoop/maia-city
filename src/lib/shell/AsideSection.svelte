<script lang="ts">
	// I-196: the one free block of an aside (a list, a chart): the same heading as AsideNav and
	// AsideMeta, then what the view draws.
	import type { Snippet } from 'svelte';

	let { heading, children }: { heading: string; children: Snippet } = $props();
</script>

<section class="aside-section" aria-label={heading}>
	<h2>{heading}</h2>
	{@render children()}
</section>

<style>
	:global(:is(.aside-nav, .aside-meta, .aside-section)) + .aside-section,
	.aside-section + :global(:is(.aside-nav, .aside-meta)) {
		margin-top: 1.25rem;
	}
	h2 {
		margin: 0 0 0.4rem;
		font-family: var(--sans);
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--muted);
	}
</style>
