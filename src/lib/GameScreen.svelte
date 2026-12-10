<script lang="ts">
	import { op, query } from './data.svelte';
	// I-136: the citizens' game screen, a mock for now. game.hello decides on the server who may
	// see it; anyone else gets the way to become a citizen (I-135), which is the journey (I-159;
	// onMembership leads there). A paid checkout returns here.

	let { onMembership }: { onMembership: () => void } = $props();

	type Hello = { hello: string; name: string };
	// I-159: the refusal's code travels on the error, not in its message; it answers null.
	const hello = query(() =>
		op<Hello>('game.hello').catch((e) => {
			if ((e as { code?: string }).code === 'not_citizen') return null;
			throw e;
		})
	);
</script>

<section class="game" aria-label="Game">
	{#if hello.value}
		<h2>{hello.value.hello}</h2>
		<p class="line">Welcome, {hello.value.name}. The game starts here.</p>
	{:else if hello.value === null}
		<h2>For citizens</h2>
		<p class="line">
			The game is open to citizens. If you have just paid, it can take a moment to arrive.
		</p>
		<button type="button" class="primary" onclick={onMembership}>Become a citizen</button>
	{:else if hello.error}
		<p class="error" role="alert">{hello.error}</p>
	{:else}
		<p>Loading…</p>
	{/if}
</section>

<style>
	.game {
		max-width: 40rem;
		margin: 3rem auto;
		padding: 2.4rem 2rem;
		border-radius: var(--radius);
		background:
			radial-gradient(120% 80% at 100% 0%, rgba(243, 154, 30, 0.16), transparent 60%), var(--card);
		box-shadow: var(--shadow);
		text-align: center;
	}
	h2 {
		margin: 0.4rem 0 0.8rem;
		font-size: var(--text-display);
		line-height: 1.05;
		overflow-wrap: anywhere;
	}
	.line {
		color: var(--muted);
	}
	.primary {
		margin-top: 1rem;
		background: var(--amber);
		border-color: var(--amber);
		color: var(--ink);
	}
</style>
