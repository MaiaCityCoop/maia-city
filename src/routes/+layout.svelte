<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import { resolve } from '$app/paths';
	import { chrome } from '#lib/chrome.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Maia City</title>
</svelte:head>

<div class="page">
	{@render children()}
	{#if chrome.footer}
		<footer>
			<a href={resolve('site-notice/')}>Site notice</a>
			<a href={resolve('privacy-policy/')}>Privacy</a>
		</footer>
	{/if}
</div>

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
	.page {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
	}
	.page > :global(main) {
		flex: 1;
		width: 100%;
		box-sizing: border-box;
	}
	footer {
		display: flex;
		justify-content: flex-end;
		gap: 2rem;
		max-width: 1100px;
		width: 100%;
		box-sizing: border-box;
		margin: 2rem auto 0;
		padding: 1.2rem 1.5rem;
		border-top: 1px solid #262a33;
	}
	footer a {
		color: #8a8f9a;
		font-size: 0.8rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		text-decoration: none;
	}
	footer a:hover {
		color: #e8e8ea;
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
