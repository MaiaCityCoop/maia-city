<script lang="ts">
	// I-196: the one bottom bar. Left to right: the left aside's button at the edge, back (detail
	// views, I-119) beside it (Samuel, 2026-12-09), the centre (the nav pill when signed in), the right
	// aside's button. The aside buttons show only on a phone or tablet, where the asides are drawers,
	// and only when the view has that aside. Every round button shares the pill's height and its
	// distance from the bottom.
	import type { Snippet } from 'svelte';
	import { BACK } from '../back';
	import Icon from '../Icon.svelte';
	import { shell } from './slots.svelte';

	let { center }: { center: Snippet } = $props();
	const s = $derived(shell.slots);
	const toggle = (side: 'left' | 'right') => (shell.drawer = shell.drawer === side ? null : side);
</script>

<div class="bar">
	<div class="edge start">
		{#if s.left}
			<button
				class="round toggle"
				aria-label="Navigation"
				aria-expanded={shell.drawer === 'left'}
				onclick={() => toggle('left')}
			>
				<Icon name="panel-left" size={20} />
			</button>
		{/if}
		{#if s.back}
			<button class="round" aria-label={BACK[s.back.to]} onclick={s.back.onclick}>
				<Icon name="back" size={20} />
			</button>
		{/if}
	</div>
	<div class="center">{@render center()}</div>
	<div class="edge end">
		{#if s.right}
			<button
				class="round toggle"
				aria-label="Details"
				aria-expanded={shell.drawer === 'right'}
				onclick={() => toggle('right')}
			>
				<Icon name="panel-right" size={20} />
			</button>
		{/if}
	</div>
</div>

<style>
	.bar {
		position: fixed;
		left: max(0.6rem, env(safe-area-inset-left));
		right: max(0.6rem, env(safe-area-inset-right));
		bottom: 0.5rem;
		margin-bottom: var(--pill-safe);
		height: var(--pill-height);
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 0.5rem;
		/* above an open drawer, so its button closes it again */
		z-index: var(--z-nav-menu);
		/* Only the buttons take taps: the content shows and scrolls between them. */
		pointer-events: none;
	}
	.bar > * {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.bar > * > :global(*) {
		pointer-events: auto;
	}
	.end {
		justify-content: flex-end;
	}
	.round {
		width: var(--pill-height);
		height: var(--pill-height);
		padding: 0;
		border: 0;
		border-radius: 50%;
		display: grid;
		place-items: center;
		color: var(--muted);
		background: color-mix(in srgb, var(--card) 80%, transparent);
		backdrop-filter: blur(12px);
		box-shadow: var(--shadow);
	}
	.round:hover:not(:disabled) {
		color: var(--ink);
	}
	.toggle[aria-expanded='true'] {
		color: var(--navy);
		background: var(--card);
	}
	/* A wide screen shows the asides beside the content: no buttons for them. */
	@media (min-width: 1024px) {
		.toggle {
			display: none;
		}
	}
</style>
