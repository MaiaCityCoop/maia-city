<script lang="ts">
	// One row of filter chips, each with its count: the Resources library and the Identities page.
	export type Chip = { key: string; label: string; count: number; on: boolean; pick: () => void };

	let { chips, label }: { chips: Chip[]; label: string } = $props();
</script>

<div class="filters" role="group" aria-label={label}>
	{#each chips as c (c.key)}
		<button class="chip" class:on={c.on} onclick={c.pick}>
			{c.label} <span>{c.count}</span>
		</button>
	{/each}
</div>

<style>
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-bottom: 0.9rem;
	}
	.chip {
		font-size: 0.8rem;
	}
	.chip span {
		color: var(--muted);
		margin-left: 0.2rem;
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.chip.on span {
		color: rgb(244 238 226 / 70%);
	}
</style>
