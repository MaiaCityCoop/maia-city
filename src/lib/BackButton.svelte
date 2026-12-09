<script lang="ts">
	// I-119: the one way back on a detail view: round, icon only, at the bottom left in the nav
	// pill's style, where a thumb reaches it.
	import { BACK } from './back';
	import Icon from './Icon.svelte';

	let { to, onclick }: { to: keyof typeof BACK; onclick: () => void } = $props();
</script>

<button class="round" aria-label={BACK[to]} {onclick}><Icon name="back" size={20} /></button>

<style>
	.round {
		position: fixed;
		left: max(0.6rem, env(safe-area-inset-left));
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
		z-index: var(--z-nav);
	}
	.round:hover {
		color: var(--ink);
	}
</style>
