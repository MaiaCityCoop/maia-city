<script lang="ts">
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';
	// The bottom navigation pill (I-30): home, avenMAIA (the star) and who you are. I-195: everyone
	// sees the star; only admins are handed onMaia, so for anyone else it is there but disabled.
	// I-71: the right wing is the account: the signed-in person's initial; it opens a small panel
	// centred above the logo (I-89) with name, role, the profile page (I-236) and Sign out. A click
	// outside or Escape closes it; the panel is kept inside the screen.
	import { resolve } from '$app/paths';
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
	let star = $state<HTMLButtonElement>();
	let panel = $state<HTMLDivElement>();
	let left = $state(0);
	const MARGIN = 12;

	/** Centres the panel over the logo (I-89), then keeps it inside the viewport. */
	function place() {
		if (!button || !panel) return;
		const b = (star ?? button).getBoundingClientRect();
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

<nav class="pill control" aria-label="Quick">
	<button type="button" class="home" aria-label="Home" onclick={onHome}>
		<Icon name="home" size={19} />
	</button>
	<button
		type="button"
		bind:this={star}
		class="star"
		aria-label={onMaia ? 'Talk to avenMAIA' : 'avenMAIA (admins only)'}
		title={onMaia ? undefined : 'avenMAIA is for admins for now'}
		disabled={!onMaia}
		onclick={onMaia}
	>
		<Logo size="100%" />
	</button>
	<button
		type="button"
		bind:this={button}
		class="me text-xs"
		aria-label={`Account: ${me.name}`}
		aria-haspopup="menu"
		aria-expanded={open}
		onclick={toggle}
	>
		{initial}
	</button>
</nav>

{#if open}
	<div
		class="account radius-field"
		role="menu"
		aria-label="Account"
		bind:this={panel}
		style:left={`${left}px`}
	>
		<p class="name">{me.name}</p>
		<p class="role text-sm"><strong class={me.role}>{me.role}</strong> · {ENV_NAME}</p>
		<a role="menuitem" class="profile radius-xs" href={resolve('profile/')}>Profile</a>
		<button type="button" role="menuitem" class="out radius-xs" onclick={onSignOut}>
			Sign out
		</button>
		<!-- I-196: the bottom bar holds the screen's edge, so the legal links live here. -->
		<p class="legal text-sm">
			<a role="menuitem" href={resolve('site-notice/')}>Site notice</a>
			<a role="menuitem" href={resolve('privacy-policy/')}>Privacy</a>
		</p>
	</div>
{/if}

<style>
	/* I-196: the bottom bar places the pill at its centre. */
	.pill {
		height: var(--pill-height);
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0 0.35rem;
		/* I-235: navy with light icons, the one dark control (+layout.svelte); the menu stays light. */
		z-index: var(--z-nav);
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
	.home {
		color: var(--navy-ink);
	}
	.home:hover {
		color: var(--white);
	}
	.home,
	.me {
		width: 2.75rem;
		height: 2.75rem;
		margin: -0.4rem 0;
	}
	.star {
		width: 3.68rem;
		height: 3.68rem;
		/* I-290: the circle is the button's, not the picture's. The logo's disc is not quite round
		   and stops short of its viewBox, so the button never shrinks into an oval, is filled
		   with the disc's own navy and clips the logo to the ring: no light rim inside the gold.
		   I-329: it is round by the global button's pill radius (+layout.svelte), not its own. */
		aspect-ratio: 1;
		flex: none;
		overflow: hidden;
		background: var(--logo-disc);
		margin: -0.8rem 0;
		border: 2px solid var(--amber);
		box-shadow: var(--shadow);
		transition: transform 0.15s;
	}
	/* Hover only grows it; the ring stays gold, not the global button's navy. */
	.star:hover:not(:disabled) {
		border-color: var(--amber);
		transform: scale(1.1);
	}
	/* The hexagon is drawn behind the initial, so the tap target stays the whole square. */
	.me {
		position: relative;
		isolation: isolate;
		font-weight: 700;
		color: var(--navy);
	}
	.me::before {
		content: '';
		position: absolute;
		inset: 0.415rem;
		z-index: var(--z-below);
		background: var(--amber);
		clip-path: polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0% 50%);
	}
	.account {
		position: fixed;
		bottom: calc(var(--pill-safe) + var(--pill-height) + 1.25rem);
		width: 14rem;
		max-width: calc(100vw - 24px);
		box-sizing: border-box;
		padding: 0.9rem 1rem;
		background: var(--card);
		box-shadow: var(--shadow);
		z-index: var(--z-nav-menu);
	}
	.account p {
		margin: 0;
	}
	.name {
		font-weight: 700;
	}
	.role {
		margin-top: 0.15rem !important;
		color: var(--muted);
	}
	.admin {
		color: var(--amber-dark);
	}
	.traveler {
		color: var(--navy);
	}
	.legal {
		display: flex;
		gap: 1rem;
		margin-top: 0.7rem !important;
	}
	.legal a {
		color: var(--muted);
		text-decoration: none;
	}
	.legal a:hover {
		color: var(--ink);
	}
	.profile {
		display: block;
		margin-top: 0.8rem;
		padding: 0.45rem 0;
		text-align: center;
		text-decoration: none;
		color: var(--ink);
		border: 1px solid var(--line, currentColor);
	}
	.profile:hover {
		background: color-mix(in srgb, var(--ink) 6%, transparent);
	}
	.out {
		margin-top: 0.5rem;
		width: 100%;
		padding: 0.45rem 0;
		border: 1px solid var(--line, currentColor);
		color: var(--ink);
	}
	.out:hover {
		background: color-mix(in srgb, var(--ink) 6%, transparent);
	}
</style>
