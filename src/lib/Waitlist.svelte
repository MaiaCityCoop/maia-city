<script lang="ts">
	// Travelers have no access yet: they wait until an admin lets them in.
	import type { Me } from './api';
	import Icon from './Icon.svelte';

	let { me }: { me: Me } = $props();
</script>

<section class="wait">
	<span class="mark"><Icon name="live" size={28} /></span>
	<p class="eyebrow">Maia City · Wait list</p>
	<h2>You're on the wait list</h2>
	<p class="line">
		Thank you, {me.name}. Maia City is open to its builders only for now. Your account is ready;
		we'll let you in as soon as there is room.
	</p>
</section>

<style>
	.wait {
		max-width: 40rem;
		margin: 3rem auto;
		padding: 2.4rem 2.6rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
		text-align: center;
	}
	.mark {
		width: 3.4rem;
		height: 3.4rem;
		margin: 0 auto 1rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--navy);
		color: var(--amber);
		box-shadow: 0 0 0 4px var(--amber);
	}
	.eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.4rem 0 0.8rem;
		font-size: clamp(2rem, 4vw, 2.8rem);
		line-height: 1.05;
	}
	.line {
		margin: 0;
		font-size: 1.05rem;
		line-height: 1.55;
		color: var(--text);
	}
</style>
