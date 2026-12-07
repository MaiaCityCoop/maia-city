<script lang="ts">
	// The bottom navigation pill (I-30): home, avenMAIA (the star, admins only) and who you are.
	// I-71: the right wing is the account: the signed-in person's initial; it opens a small panel
	// centred above it with name, role and Sign out. No profile settings exist yet, so none are
	// shown. A click outside or Escape closes it; the panel is kept inside the screen.
	import { ENV_NAME } from './api';

	let {
		me,
		onHome,
		onMaia,
		onSignOut
	}: {
		me: { name: string; role: string };
		onHome: () => void;
		onMaia?: () => void;
		onSignOut: () => void;
	} = $props();
	const initial = $derived((me.name.trim()[0] ?? '?').toUpperCase());

	let open = $state(false);
	let button = $state<HTMLButtonElement>();
	let panel = $state<HTMLDivElement>();
	let left = $state(0);
	const MARGIN = 12;

	/** Centres the panel over the button, then keeps it inside the viewport. */
	function place() {
		if (!button || !panel) return;
		const b = button.getBoundingClientRect();
		const w = panel.offsetWidth;
		const centred = b.left + b.width / 2 - w / 2;
		left = Math.max(MARGIN, Math.min(centred, window.innerWidth - w - MARGIN));
	}
	function toggle() {
		open = !open;
		if (open) queueMicrotask(place);
	}
	function outside(e: PointerEvent) {
		const t = e.target as Node;
		if (open && !panel?.contains(t) && !button?.contains(t)) open = false;
	}
	function key(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			open = false;
			button?.focus();
		}
	}
	$effect(() => {
		if (open) place();
	});
</script>

<svelte:window onpointerdown={outside} onkeydown={key} onresize={() => open && place()} />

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
	{#if onMaia}
		<button class="star" aria-label="Talk to avenMAIA" onclick={onMaia}>
			<svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
				<path
					d="M20 3 23.2 16.8 37 20 23.2 23.2 20 37 16.8 23.2 3 20 16.8 16.8Z"
					fill="var(--amber)"
				/>
				<circle cx="20" cy="20" r="4.5" fill="var(--amber-ink, #f4d58d)" opacity="0.85" />
			</svg>
		</button>
	{/if}
	<button
		bind:this={button}
		class="me"
		aria-label={`Account: ${me.name}`}
		aria-haspopup="menu"
		aria-expanded={open}
		onclick={toggle}
	>
		{initial}
	</button>
</nav>

{#if open}
	<div class="account" role="menu" aria-label="Account" bind:this={panel} style:left={`${left}px`}>
		<p class="name">{me.name}</p>
		<p class="role"><strong class={me.role}>{me.role}</strong> · {ENV_NAME}</p>
		<button role="menuitem" class="out" onclick={onSignOut}>Sign out</button>
	</div>
{/if}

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
		font-weight: 700;
		font-size: 0.9rem;
		color: var(--navy);
		background: var(--card);
		clip-path: polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0% 50%);
	}
	.me[aria-expanded='true'] {
		background: var(--amber);
	}
	.account {
		position: fixed;
		bottom: 5.4rem;
		width: 14rem;
		max-width: calc(100vw - 24px);
		box-sizing: border-box;
		padding: 0.9rem 1rem;
		border-radius: 14px;
		background: var(--card);
		box-shadow: var(--shadow);
		z-index: 41;
	}
	.account p {
		margin: 0;
	}
	.name {
		font-weight: 700;
	}
	.role {
		margin-top: 0.15rem !important;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.admin {
		color: #9a6a0b;
	}
	.traveler {
		color: var(--navy);
	}
	.out {
		margin-top: 0.8rem;
		width: 100%;
		padding: 0.45rem 0;
		border-radius: 8px;
		border: 1px solid var(--line, currentColor);
		color: var(--ink);
	}
	.out:hover {
		background: color-mix(in srgb, var(--ink) 6%, transparent);
	}
</style>
