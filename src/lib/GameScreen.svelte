<script lang="ts">
	// I-136: the citizens' game screen, a mock for now. game.hello decides on the server who may
	// see it; anyone else gets the way to become a citizen (I-135), which is the journey (I-159;
	// onMembership leads there). A paid checkout returns here.
	import { errorText } from './error-text';
	import { op } from './intents.svelte';

	let { onMembership }: { onMembership: () => void } = $props();

	let hello = $state<{ hello: string; name: string } | null>(null);
	let refused = $state(false);
	let error = $state<string | null>(null);

	$effect(() => {
		op<{ hello: string; name: string }>('game.hello').then(
			(r) => (hello = r),
			(e) => {
				// I-159: the refusal's code travels on the error, not in its message.
				if ((e as { code?: string }).code === 'not_citizen') refused = true;
				else error = errorText(e);
			}
		);
	});
</script>

<section class="game" aria-label="Game">
	{#if hello}
		<p class="eyebrow">Maia City · Citizens</p>
		<h2>{hello.hello}</h2>
		<p class="line">Welcome, {hello.name}. The game starts here.</p>
	{:else if refused}
		<p class="eyebrow">Maia City · Citizens</p>
		<h2>For citizens</h2>
		<p class="line">
			The game is open to citizens. If you have just paid, it can take a moment to arrive.
		</p>
		<button class="primary" onclick={onMembership}>Become a citizen</button>
	{:else if error}
		<p class="error" role="alert">{error}</p>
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
		font-size: clamp(2rem, 5vw, 3rem);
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
	.error {
		color: var(--red);
	}
</style>
