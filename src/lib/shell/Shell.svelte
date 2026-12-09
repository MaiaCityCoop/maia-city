<script lang="ts">
	// I-196: the one app shell around every signed-in view. The view is the centre; its left and
	// right asides (slots.svelte.ts) are columns beside it on a wide screen and slide-in drawers on
	// phone and tablet, closed by Escape, a tap outside or their button in the bottom bar.
	import type { Snippet } from 'svelte';
	import BottomBar from './BottomBar.svelte';
	import { shell } from './slots.svelte';

	let {
		children,
		centre,
		fit = false
	}: { children: Snippet; centre: Snippet; fit?: boolean } = $props();

	function key(e: KeyboardEvent) {
		if (shell.open && e.key === 'Escape') shell.open = null;
	}
</script>

<svelte:window onkeydown={key} />

<div class="shell" class:fit class:has-left={shell.left} class:has-right={shell.right}>
	{#if shell.left}
		<aside
			id="aside-left"
			class="side left"
			class:open={shell.open === 'left'}
			aria-label="Sections"
		>
			{@render shell.left()}
		</aside>
	{/if}
	<div class="centre">{@render children()}</div>
	{#if shell.right}
		<aside
			id="aside-right"
			class="side right"
			class:open={shell.open === 'right'}
			aria-label="Details"
		>
			{@render shell.right()}
		</aside>
	{/if}
</div>
{#if shell.open && shell[shell.open]}
	<button class="scrim" aria-label="Close the panel" onclick={() => (shell.open = null)}></button>
{/if}
<BottomBar {centre} />

<style>
	.shell {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	.shell.fit {
		flex: 1;
		min-height: 0;
		align-items: stretch;
	}
	.centre {
		min-width: 0;
	}
	.shell.fit .centre {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		min-width: 0;
	}
	/* Wide: the asides stand beside the content and scroll with the page. */
	@media (min-width: 1100px) {
		.shell.has-left {
			grid-template-columns: 15rem minmax(0, 1fr);
		}
		.shell.has-right {
			grid-template-columns: minmax(0, 1fr) 22rem;
		}
		.shell.has-left.has-right {
			grid-template-columns: 15rem minmax(0, 1fr) 22rem;
		}
		.side {
			position: sticky;
			top: 5rem;
			max-height: calc(100vh - 6rem);
			overflow-y: auto;
		}
		.scrim {
			display: none;
		}
	}
	/* Phone and tablet: each aside is a drawer from its own edge, above the content, below the bar.
	   A closed drawer is not drawn at all (no off-screen box to pan to, nothing to tab into). */
	@media (max-width: 1099.98px) {
		.side {
			position: fixed;
			top: 0;
			bottom: 0;
			width: min(22rem, 86vw);
			box-sizing: border-box;
			padding: 1rem 1rem calc(var(--pill-height) + var(--pill-safe) + 1.5rem);
			overflow-y: auto;
			background: var(--bg);
			box-shadow: var(--shadow);
			z-index: 36;
			display: none;
		}
		.side.open {
			display: flex;
		}
		.left {
			left: 0;
			animation: from-left 0.2s ease-out;
		}
		.right {
			right: 0;
			animation: from-right 0.2s ease-out;
		}
		.scrim {
			position: fixed;
			inset: 0;
			padding: 0;
			border: 0;
			background: rgba(6, 10, 28, 0.32);
			z-index: 35;
		}
	}
	@keyframes from-left {
		from {
			transform: translateX(-105%);
		}
	}
	@keyframes from-right {
		from {
			transform: translateX(105%);
		}
	}
</style>
