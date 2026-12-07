<script lang="ts">
	// The bottom navigation pill (I-30): home, avenMAIA (the star) and who you are.
	let { name, onHome, onMaia }: { name: string; onHome: () => void; onMaia: () => void } = $props();
	const initials = $derived(
		name
			.split(/\s+/)
			.map((w) => w[0] ?? '')
			.join('')
			.slice(0, 2)
			.toUpperCase()
	);
</script>

<nav class="pill" aria-label="Quick">
	<button class="home" aria-label="Home" onclick={onHome}>
		<svg
			width="24"
			height="24"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linejoin="round"
		>
			<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1z" />
		</svg>
	</button>
	<button class="star" aria-label="Talk to avenMAIA" onclick={onMaia}>
		<svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
			<path
				d="M20 3 23.2 16.8 37 20 23.2 23.2 20 37 16.8 23.2 3 20 16.8 16.8Z"
				fill="var(--amber)"
			/>
			<circle cx="20" cy="20" r="4.5" fill="var(--amber-ink, #f4d58d)" opacity="0.85" />
		</svg>
	</button>
	<span class="me" title={name}>{initials}</span>
</nav>

<style>
	.pill {
		position: fixed;
		left: 50%;
		bottom: 1.1rem;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 1.1rem;
		padding: 0.35rem 1.2rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--card) 80%, transparent);
		backdrop-filter: blur(12px);
		box-shadow: var(--shadow);
		z-index: 40;
	}
	button {
		border: 0;
		background: none;
		padding: 0;
		cursor: pointer;
		color: var(--muted);
		display: grid;
		place-items: center;
	}
	.home:hover {
		color: var(--ink);
	}
	.star {
		width: 4.6rem;
		height: 4.6rem;
		margin: -1rem 0;
		border-radius: 50%;
		background: var(--navy);
		border: 3px solid var(--amber);
		box-shadow: var(--shadow);
		transition: transform 0.15s;
	}
	.star:hover {
		transform: scale(1.05);
	}
	.me {
		width: 2.4rem;
		height: 2.4rem;
		display: grid;
		place-items: center;
		font-weight: 700;
		font-size: 0.85rem;
		color: var(--navy);
		background: var(--card);
		clip-path: polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0% 50%);
	}
</style>
