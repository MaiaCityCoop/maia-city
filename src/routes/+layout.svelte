<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Maia City</title>
</svelte:head>

{@render children()}

<style>
	:global(body) {
		margin: 0;
		font-family: system-ui, sans-serif;
		background: #0f1115;
		color: #e8e8ea;
	}
	:global(button, input) {
		font: inherit;
	}
	:global(button) {
		cursor: pointer;
		border: 1px solid #3a3f4b;
		background: #1b1e25;
		color: inherit;
		border-radius: 6px;
		padding: 0.35rem 0.7rem;
	}
	:global(button:disabled) {
		opacity: 0.5;
		cursor: default;
	}
	:global(input) {
		border: 1px solid #3a3f4b;
		background: #15171d;
		color: inherit;
		border-radius: 6px;
		padding: 0.4rem 0.6rem;
	}
</style>
