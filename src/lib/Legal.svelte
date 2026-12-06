<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<svelte:head><title>{title} · Maia City</title></svelte:head>

<main class="legal">
	<a class="back" href={resolve('/')}>← Maia City</a>
	<h1>{title}</h1>
	{@render children()}
</main>

<style>
	.legal {
		max-width: 760px;
		margin: 0 auto;
		padding: 1.5rem;
		line-height: 1.55;
	}
	.back {
		color: var(--muted);
		text-decoration: none;
		font-size: 0.9rem;
	}
	.legal :global(h2) {
		font-size: 1.1rem;
		margin-top: 2rem;
	}
	.legal :global(h3) {
		font-size: 0.98rem;
		margin-top: 1.4rem;
	}
	.legal :global(p),
	.legal :global(li) {
		color: var(--text);
	}
	.legal :global(a) {
		color: var(--navy);
	}
</style>
