<script lang="ts">
	// I-196: the one metadata block of an aside: a heading, then label and value rows. A value may
	// be drawn by the view (a snippet) when it is more than text: a link, a status, a list.
	import type { Snippet } from 'svelte';

	export type MetaRow = { label: string; value: string | number | Snippet };
	let { heading, rows }: { heading: string; rows: MetaRow[] } = $props();
</script>

<section class="aside-meta" aria-label={heading}>
	<h2>{heading}</h2>
	<dl>
		{#each rows.filter((r) => r.value !== '' && r.value !== null) as r (r.label)}
			<dt>{r.label}</dt>
			<dd>
				{#if typeof r.value === 'function'}{@render r.value()}{:else}{r.value}{/if}
			</dd>
		{/each}
	</dl>
</section>

<style>
	.aside-meta + :global(.aside-meta),
	.aside-meta + :global(.aside-nav) {
		margin-top: 1.25rem;
	}
	h2 {
		margin: 0 0 0.4rem;
		font-family: var(--sans);
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--muted);
	}
	dl {
		margin: 0;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 0.35rem 0.9rem;
		font-size: 0.9rem;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
		color: var(--text);
	}
</style>
