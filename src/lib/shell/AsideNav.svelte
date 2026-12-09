<script lang="ts">
	// I-196: the one sub-nav of an aside: tabs, rooms and filters alike. A heading, then one row per
	// choice with its count; the chosen one is marked. Picking one on a phone closes the drawer.
	import { shell } from './slots.svelte';

	export type NavItem = {
		key: string;
		label: string;
		count?: number;
		on: boolean;
		pick: () => void;
	};
	let { heading, items }: { heading: string; items: NavItem[] } = $props();
	const pick = (i: NavItem) => {
		i.pick();
		shell.drawer = null;
	};
</script>

<nav class="aside-nav" aria-label={heading}>
	<h2>{heading}</h2>
	<ul>
		{#each items as i (i.key)}
			<li>
				<button class:on={i.on} aria-current={i.on ? 'true' : undefined} onclick={() => pick(i)}>
					<span>{i.label}</span>
					{#if i.count !== undefined}<small>{i.count}</small>{/if}
				</button>
			</li>
		{/each}
	</ul>
</nav>

<style>
	.aside-nav + :global(.aside-nav),
	.aside-nav + :global(.aside-meta) {
		margin-top: 1.25rem;
	}
	h2 {
		margin: 0 0 0.4rem;
		font-family: var(--sans);
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--muted);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.15rem;
	}
	button {
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.6rem;
		padding: 0.45rem 0.7rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text);
		text-align: left;
		font-weight: 400;
	}
	button:hover:not(:disabled) {
		background: var(--card-2);
	}
	button.on {
		background: var(--card-2);
		color: var(--ink);
		font-weight: 600;
		box-shadow: var(--shadow);
	}
	small {
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
</style>
