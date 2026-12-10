<script lang="ts" generics="C extends string">
	// I-327 (I-312 slice 2): the board of columns the intent board (I-48, I-57, I-70, I-293) and the
	// story board (I-127) both draw. It owns the grid, the columns and the cards' look; a view gives
	// its columns and draws each one's header and cards (class="card", a .title in each).
	import type { Snippet } from 'svelte';

	let {
		columns,
		label,
		fill = false,
		strip = null,
		status,
		column
	}: {
		columns: readonly C[];
		/** A column's name, for screen readers. */
		label: (c: C) => string;
		/** The board takes the height left; each column runs to the bottom and scrolls on its own. */
		fill?: boolean;
		/** The column folded to a narrow strip, if any. */
		strip?: C | null;
		/** The sync state, readable as data-status on each column (e2e reads it). */
		status?: string;
		column: Snippet<[C]>;
	} = $props();
</script>

<div
	class="board"
	class:fill
	style:--cols={columns.length}
	style:--open={columns.length - (strip && columns.includes(strip) ? 1 : 0)}
>
	{#each columns as c (c)}
		<section
			class="column"
			class:collapsed={c === strip}
			data-state={c}
			data-status={status}
			aria-busy={status === 'connecting'}
			aria-label={label(c)}
		>
			{@render column(c)}
		</section>
	{/each}
</div>

<style>
	.board {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(150px, 1fr));
		gap: 0.45rem;
		align-items: start;
		overflow-x: auto;
		padding-bottom: 0.4rem;
	}
	/* I-48: the board takes the height left and does not grow past it; each column scrolls. */
	.board.fill {
		flex: 1;
		min-height: 0;
		align-items: stretch;
		overflow-y: hidden;
	}
	/* I-70: a collapsed column takes a narrow strip, its name and count read top to bottom. */
	.board:has(> .collapsed) {
		grid-template-columns: repeat(var(--open), minmax(150px, 1fr)) 2.4rem;
	}
	.column {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 0 0.4rem 0.6rem;
		min-height: 12rem;
	}
	/* I-57: the column runs to the bottom of the screen; its last card scrolls clear of the nav pill. */
	.fill > .column {
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding-bottom: 6rem;
	}
	.column.collapsed {
		padding: 0;
	}
	.column > :global(header) {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
		margin: 0 0.25rem 0.45rem;
		padding-top: 0.5rem;
		background: var(--card);
		color: var(--ink);
	}
	.fill > .column > :global(header) {
		position: sticky;
		top: 0;
		z-index: var(--z-raised);
	}
	.column > :global(header h3) {
		margin: 0;
		flex: 1;
		font-size: var(--text-xs);
	}
	.column :global(.n) {
		font-family: var(--serif);
		font-size: var(--text-lg);
		color: var(--ink);
	}
	.column :global(.card) {
		all: unset;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		width: 100%;
		cursor: pointer;
		background: var(--card-2);
		border-radius: var(--radius-sm);
		padding: 0.35rem 0.5rem;
		margin-bottom: 0.25rem;
		box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 5%, transparent);
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}
	.column :global(.card:hover) {
		transform: translateY(-1px);
		box-shadow: var(--shadow);
	}
	.column :global(.card:focus-visible) {
		outline: 2px solid var(--amber);
		outline-offset: 2px;
	}
	.column :global(.card .eyebrow) {
		margin: 0;
		font-size: var(--text-xs);
	}
	/* I-70: a title takes at most two lines. */
	.column :global(.title) {
		margin: 0;
		font-family: var(--serif);
		font-weight: 400;
		font-size: var(--text-md);
		line-height: 1.2;
		color: var(--ink);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	/* I-87: a thin line under the card, filled as far as the card has come. */
	.column :global(.card .bar) {
		margin-top: 0.3rem;
	}
	@media (max-width: 760px) {
		.board {
			grid-template-columns: repeat(var(--cols), 85vw);
			scroll-snap-type: x mandatory;
		}
		.board:has(> .collapsed) {
			grid-template-columns: repeat(var(--open), 85vw) 2.4rem;
		}
		.board.fill {
			padding-bottom: 0.75rem;
		}
		/* I-293: the board clips below its padding, so the shadow must fade out inside it. */
		.column {
			scroll-snap-align: start;
			box-shadow: var(--shadow-close);
		}
	}
</style>
