<script lang="ts">
	// While avenMAIA works (I-283: out of MaiaChat, beside her spark): what she is doing, by the
	// seconds since the question was sent. Shown only while busy, so the count starts when it appears.
	let waited = $state(0);
	$effect(() => {
		const tick = setInterval(() => (waited += 1), 1000);
		return () => clearInterval(tick);
	});
</script>

<span class="thinking">
	avenMAIA is thinking<span class="dots"><i>.</i><i>.</i><i>.</i></span>
	<small>
		{waited < 4
			? 'asking the attested model'
			: waited < 15
				? 'working on the board and verifying the answer'
				: 'still working, longer requests take up to a minute'} · {waited} s
	</small>
</span>

<style>
	.thinking {
		color: var(--navy);
	}
	.thinking small {
		display: block;
		color: var(--muted);
		font-size: 0.78rem;
	}
	.dots i {
		font-style: normal;
		animation: dot 1.2s infinite;
	}
	.dots i:nth-child(2) {
		animation-delay: 0.2s;
	}
	.dots i:nth-child(3) {
		animation-delay: 0.4s;
	}
	@keyframes dot {
		0%,
		80%,
		100% {
			opacity: 0.15;
		}
		40% {
			opacity: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.dots i {
			animation: none;
		}
	}
</style>
