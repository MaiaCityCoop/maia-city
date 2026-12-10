<script lang="ts">
	// I-329 (I-312): the one card of the OAuth sign-in pages (login, consent): the page's own title
	// and content (the h1 stays in the route, I-196), then the error of its action, drawn once.
	import type { Snippet } from 'svelte';

	let { error = null, children }: { error?: string | null; children: Snippet } = $props();
</script>

<main class="auth-card">
	{@render children()}
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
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
	.auth-card :global(h1) {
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
