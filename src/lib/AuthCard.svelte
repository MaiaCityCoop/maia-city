<script lang="ts">
	// I-329 (I-312): the one card of the OAuth sign-in pages (login, consent): a title, the page's
	// own content, and the error of its action drawn once as the global .error.
	import type { Snippet } from 'svelte';

	let {
		title,
		error = null,
		children
	}: { title: string; error?: string | null; children: Snippet } = $props();
</script>

<main class="auth-card">
	<h1 class="text-xl">{title}</h1>
	{@render children()}
	{#if error}<p class="error" role="alert">{error}</p>{/if}
</main>

<style>
	.auth-card {
		max-width: 460px;
		margin: 4rem auto;
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	h1 {
		margin: 0;
	}
	/* the page's own lines are hints; its error keeps the global .error's colour */
	.auth-card :global(p) {
		margin: 0;
	}
	.auth-card :global(p:not(.error)) {
		color: var(--muted);
	}
	.auth-card :global(.actions) {
		display: flex;
		gap: var(--space-2);
	}
	.auth-card :global(.link) {
		color: var(--navy);
	}
</style>
