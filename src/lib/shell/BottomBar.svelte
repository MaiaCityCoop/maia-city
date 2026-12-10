<script lang="ts">
	// I-196: the one bottom bar. Left to right: the left aside's button at the edge, back (detail
	// views, I-119) beside it (Samuel, 2026-12-09), the centre (the nav pill when signed in), the right
	// aside's button. The aside buttons show only on a phone or tablet, where the asides are drawers,
	// and only when the view has that aside. Every round button shares the pill's height and its
	// distance from the bottom. I-235: every button is the one dark control (+layout.svelte); an open
	// drawer's button stays dark and becomes its close tab, sliding out to the drawer's edge.
	// I-257: while a drawer is open (a phone or tablet) the pill is hidden, so nothing covers the
	// close tab or the drawer, and back hides where it would sit on the open drawer.
	import type { Snippet } from 'svelte';
	import { BACK } from '../back';
	import Icon from '../Icon.svelte';
	import { drawerToggle } from './drawer-tab';
	import { shell } from './slots.svelte';

	let { center }: { center: Snippet } = $props();
	const s = $derived(shell.slots);
	const toggle = (side: 'left' | 'right') => (shell.drawer = shell.drawer === side ? null : side);
</script>

<div class="bar" data-drawer={shell.drawer}>
	<div class="edge start">
		{#if s.left}
			{@const t = drawerToggle('left', shell.drawer)}
			<button
				class={t.class}
				aria-label="Navigation"
				aria-expanded={shell.drawer === 'left'}
				onclick={() => toggle('left')}
			>
				<Icon name={t.icon} size={t.size} />
			</button>
		{/if}
		{#if s.back}
			<button class="round control" aria-label={BACK[s.back.to]} onclick={s.back.onclick}>
				<Icon name="back" size={20} />
			</button>
		{/if}
	</div>
	<div class="center">{@render center()}</div>
	<div class="edge end">
		{#if s.right}
			{@const t = drawerToggle('right', shell.drawer)}
			<button
				class={t.class}
				aria-label="Details"
				aria-expanded={shell.drawer === 'right'}
				onclick={() => toggle('right')}
			>
				<Icon name={t.icon} size={t.size} />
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
	/* The shape only: colour, shadow and hover are the dark control's; an open toggle is a tab. */
	.round:not(.close-tab) {
		width: var(--pill-height);
		height: var(--pill-height);
		padding: 0;
		border: 0;
		border-radius: 50%;
		display: grid;
		place-items: center;
	}
	/* Open, a toggle slides out to its drawer's edge with the drawer (0.22s, Shell.svelte). */
	.toggle.close-tab {
		transition: transform 0.22s ease-out;
	}
	.start .toggle.close-tab {
		transform: translateX(calc(var(--drawer-width) - max(0.6rem, env(safe-area-inset-left))));
		/* the half it no longer takes, so back stays where it was */
		margin-right: calc(var(--pill-height) / 2);
	}
	.end .toggle.close-tab {
		transform: translateX(calc(-1 * var(--drawer-width) + max(0.6rem, env(safe-area-inset-right))));
	}
	@media (prefers-reduced-motion: reduce) {
		.toggle.close-tab {
			transition: none;
		}
	}
	/* I-257: an open drawer takes the bar's place: its close tab, and back only beside the drawer. */
	@media (max-width: 1023px) {
		.bar[data-drawer] .center {
			visibility: hidden;
		}
		/* back hides where it would sit on the drawer: on the left one, and on the right one when it
		   stands second, after the left aside's button */
		.bar[data-drawer='left'] .start > :not(.toggle),
		.bar[data-drawer='right'] .start > .toggle ~ * {
			visibility: hidden;
		}
	}
	/* A wide screen shows the asides beside the content: no buttons for them. */
	@media (min-width: 1024px) {
		.bar .toggle {
			display: none;
		}
	}
</style>
