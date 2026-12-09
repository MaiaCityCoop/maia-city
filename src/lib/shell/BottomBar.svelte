<script lang="ts">
	// I-196: the one bottom bar. Left to right: the view's back button (a detail view), the left
	// aside's button, the pill (or Sign in, when nobody is signed in) in the centre, the right
	// aside's button. An aside's button shows only when the view has that aside and the screen is
	// too narrow to show it beside the content (G-164 keeps back at the bottom left); under 420 px
	// back and the left button do not both fit beside the pill, and back wins.
	import type { Snippet } from 'svelte';
	import Icon from '../Icon.svelte';
	import { shell, toggle } from './slots.svelte';

	let { centre }: { centre: Snippet } = $props();
</script>

{#if shell.back}{@render shell.back()}{/if}
{#if shell.left}
	<button
		class="side left"
		class:after-back={shell.back}
		aria-label={shell.open === 'left' ? 'Close the left panel' : 'Open the left panel'}
		aria-expanded={shell.open === 'left'}
		aria-controls="aside-left"
		onclick={() => toggle('left')}
	>
		<Icon name="panel-left" size={20} />
	</button>
{/if}
{@render centre()}
{#if shell.right}
	<button
		class="side right"
		aria-label={shell.open === 'right' ? 'Close the right panel' : 'Open the right panel'}
		aria-expanded={shell.open === 'right'}
		aria-controls="aside-right"
		onclick={() => toggle('right')}
	>
		<Icon name="panel-right" size={20} />
	</button>
{/if}

<style>
	/* The same round, pill-style button as back (BackButton.svelte), on the bar's line. */
	.side {
		position: fixed;
		bottom: 0.5rem;
		margin-bottom: var(--pill-safe);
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
		cursor: pointer;
		z-index: 40;
	}
	.side:hover,
	.side[aria-expanded='true'] {
		color: var(--ink);
	}
	.left {
		left: max(0.6rem, env(safe-area-inset-left));
	}
	.left.after-back {
		left: calc(max(0.6rem, env(safe-area-inset-left)) + var(--pill-height) + 0.5rem);
	}
	.right {
		right: max(0.6rem, env(safe-area-inset-right));
	}
	/* Too narrow for back, this button and the pill side by side: back keeps the corner, and the
	   left aside's button returns once back has been used. */
	@media (max-width: 419.98px) {
		.left.after-back {
			display: none;
		}
	}
	/* Wide enough for the asides beside the content: no drawers, no buttons for them. */
	@media (min-width: 1100px) {
		.side {
			display: none;
		}
	}
</style>
