<script lang="ts">
	// Travelers have no access yet: they wait until an admin lets them in.
	import type { Me } from './api';
	import Logo from './Logo.svelte';

	let { me, onMembership, onJourney }: { me: Me; onMembership: () => void; onJourney: () => void } =
		$props();
</script>

<section class="wait">
	<Logo size="3.4rem" class="mark" />
	<p class="eyebrow">Maia City · Wait list</p>
	<h2>You're on the wait list</h2>
	<p class="line">
		Thank you, {me.name}. Maia City is open to its builders only for now. Your account is ready;
		we'll let you in as soon as there is room.
	</p>
	<!-- I-135: or become a citizen now. -->
	<button class="citizen" onclick={onMembership}>Become a citizen</button>
	<!-- I-146: levels, invite and village. -->
	<button class="citizen" onclick={onJourney}>Your journey</button>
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
	:global(.mark) {
		margin: 0 auto 0.8rem;
	}
	.eyebrow {
		margin: 0;
	}
	.citizen {
		margin-top: 1.2rem;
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
