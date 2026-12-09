<script lang="ts">
	import '@fontsource-variable/bricolage-grotesque';
	import '@fontsource-variable/unbounded';
	import '@fontsource/ibm-plex-mono/400.css';
	import '@fontsource/ibm-plex-mono/500.css';
	import { resolve } from '$app/paths';
	import { chrome } from './chrome.svelte';
	import sceneUrl from './assets/dawn-scene.svg?url';

	let { onJoin, onSignIn }: { onJoin: () => void; onSignIn: () => void } = $props();

	/** I-102: the scene is fetched as a file, not built into the JavaScript (G-129), and still
	 *  drawn inline, so its words keep the page's fonts and its animations run. */
	let scene = $state('');
	fetch(sceneUrl)
		.then((r) => (r.ok ? r.text() : ''))
		.then(
			(t) => (scene = t),
			() => {}
		);

	type Social = { name: string; href: string | null };
	/** @MaiaCityCoop everywhere; an entry without a URL is not shown. */
	const socials: Social[] = [
		{ name: 'YouTube', href: 'https://www.youtube.com/@MaiaCityCoop' },
		{ name: 'TikTok', href: 'https://www.tiktok.com/@MaiaCityCoop' },
		{ name: 'Instagram', href: 'https://www.instagram.com/maiacitycoop/' },
		{ name: 'X', href: 'https://x.com/MaiaCityCoop' },
		{ name: 'LinkedIn', href: 'https://www.linkedin.com/company/maiacitycoop/' }
	];
	const shown = socials.filter((s): s is Social & { href: string } => s.href !== null);

	/** A closed polygon with every corner rounded by k px (a quadratic curve through the corner). */
	function roundedPoly(pts: number[][], k: number): string {
		const along = (p: number[], q: number[]) => {
			const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
			const t = Math.min(k / len, 0.5);
			return `${(p[0] + (q[0] - p[0]) * t).toFixed(2)} ${(p[1] + (q[1] - p[1]) * t).toFixed(2)}`;
		};
		return (
			pts
				.map((p, i) => {
					const prev = pts[(i + pts.length - 1) % pts.length];
					const next = pts[(i + 1) % pts.length];
					return `${i ? 'L' : 'M'}${along(p, prev)} Q${p[0].toFixed(2)} ${p[1].toFixed(2)} ${along(p, next)}`;
				})
				.join(' ') + ' Z'
		);
	}

	/*
	 * One hexagon grid for everything under the horizon: flat side down, R from centre to corner.
	 * Neighbouring columns are 1.5 R apart and odd columns sit half a row lower. The grid is
	 * anchored on the centre of the waitlist button, and the social links snap onto its cells.
	 */
	const R = 32;
	const ROW = Math.sqrt(3) * R; // one row: the height of a tile
	const COL = 1.5 * R;
	const GAP = 2.5;
	const r = R - GAP; // a tile's drawn corner radius, leaving a gap to its neighbours
	const s60 = Math.sqrt(3) / 2;
	const mod2 = (n: number) => ((n % 2) + 2) % 2;
	/** A tile, centred on 0 0. */
	const tilePath = roundedPoly(
		[0, 1, 2, 3, 4, 5].map((i) => [
			r * Math.cos((Math.PI / 3) * i),
			r * Math.sin((Math.PI / 3) * i)
		]),
		6
	);
	/** The button: the cells two columns left and right of centre, joined into one long tile. */
	const ctaPath = roundedPoly(
		[
			[-(3 * R + r), 0],
			[-(3 * R + r / 2), -r * s60],
			[3 * R + r / 2, -r * s60],
			[3 * R + r, 0],
			[3 * R + r / 2, r * s60],
			[-(3 * R + r / 2), r * s60]
		],
		8
	);
	const CTA_W = 8 * R;

	let landing = $state<HTMLElement>();
	let gridEl = $state<HTMLElement>();
	let ctaEl = $state<HTMLElement>();
	let socialEl = $state<HTMLElement>();
	let gridW = $state(1440);
	let gridH = $state(450);
	/** The button's centre, in the grid layer's coordinates. */
	let origin = $state({ x: 720, y: 300 });
	/*
	 * The social links: a triangle of five grid cells pointing up, as wide as the button.
	 * Each cell is [column, row] from the apex column's base cell; odd columns sit half a row
	 * lower, so the anchor column must be even. Wide screens: right of the button, the base on
	 * the button's row. Narrow screens: under the button.
	 */
	const TRIANGLE = [
		[-2, 0],
		[-1, -0.5],
		[0, -1],
		[1, -0.5],
		[2, 0]
	];
	const TRI_W = 4 * COL + 2 * R;
	const TRI_H = 2 * ROW;
	const socialLeft = (i: number) => (TRIANGLE[i][0] + 2) * COL;
	const socialTop = (i: number) => (TRIANGLE[i][1] + 1) * ROW;
	/** How far the triangle moves to sit on grid cells. */
	let snap = $state({ x: 0, y: 0 });

	const hexes = $derived.by(() => {
		const out: { x: number; y: number }[] = [];
		const c0 = Math.floor(-origin.x / COL) - 1;
		const c1 = Math.ceil((gridW - origin.x) / COL) + 1;
		const r0 = Math.floor(-origin.y / ROW) - 1;
		const r1 = Math.ceil((gridH - origin.y) / ROW) + 1;
		for (let c = c0; c <= c1; c++) {
			for (let row = r0; row <= r1; row++) {
				out.push({ x: c * COL, y: row * ROW + (mod2(c) * ROW) / 2 });
			}
		}
		return out;
	});

	function align() {
		if (!gridEl || !ctaEl) return;
		const g = gridEl.getBoundingClientRect();
		const b = ctaEl.getBoundingClientRect();
		const cx = b.left + b.width / 2;
		const cy = b.top + b.height / 2;
		origin = { x: cx - g.left, y: cy - g.top };
		if (!socialEl) return;
		const n = socialEl.getBoundingClientRect();
		const left = n.left - snap.x; // where the triangle sits before snapping
		const top = n.top - snap.y;
		// The anchor: the base cell under the apex, 2 columns in and 1.5 rows down.
		const ax = left + 2 * COL + R;
		const ay = top + 1.5 * ROW;
		const wide = !matchMedia('(max-width: 1000px)').matches;
		// Wide: snap towards the centre so it never pokes past the page margin, base on the
		// button's row. Narrow: the nearest even column and row.
		const half = (ax - cx) / COL / 2;
		const col0 = 2 * (wide ? Math.floor(half) : Math.round(half));
		const row = wide ? 0 : Math.round((ay - cy) / ROW);
		snap = { x: cx + col0 * COL - ax, y: cy + row * ROW - ay };
	}

	$effect(() => {
		if (!landing) return;
		const ro = new ResizeObserver(() => requestAnimationFrame(align));
		ro.observe(landing);
		document.fonts?.ready.then(() => requestAnimationFrame(align));
		return () => ro.disconnect();
	});

	$effect(() => {
		chrome.footer = false;
		return () => {
			chrome.footer = true;
		};
	});
</script>

<svelte:head>
	<meta
		name="description"
		content="Maia City is the world’s first civilization-scale builder game, where you own the future. One solarpunk city at a time: first in game, then for real."
	/>
	<meta name="theme-color" content="#0c1830" />
</svelte:head>

<main class="landing" bind:this={landing}>
	<div class="sky" class:shown={scene}>
		<!-- Static, trusted asset: the approved Dawn scene (night city, singularity, solarpunk city). -->
		{@html scene}
	</div>
	<p class="worlds" aria-hidden="true">
		<span>You work to survive.</span><span>Robots work. We own them.</span>
	</p>

	<div
		class="hexgrid"
		aria-hidden="true"
		bind:this={gridEl}
		bind:clientWidth={gridW}
		bind:clientHeight={gridH}
	>
		<svg>
			<defs><path id="maia-hex" d={tilePath} /></defs>
			<g transform="translate({origin.x} {origin.y})">
				{#each hexes as h (`${h.x} ${h.y}`)}
					<use href="#maia-hex" x={h.x} y={h.y} />
				{/each}
			</g>
		</svg>
	</div>

	<div class="ground">
		<div class="spread">
			<h1>We build the world<br /><span>after the<br />singularity.</span></h1>
			<div class="rule" aria-hidden="true"></div>
			<div class="pitch">
				<p class="lead">
					One solarpunk city at a time.<br /><span>First in game, then for real.</span>
				</p>
				<p class="sub">
					Maia City is the world’s first civilization-scale builder game, where you own the future
					and get paid living in a food forest city.
				</p>
			</div>
		</div>

		<div class="actions">
			<div class="corner">
				<p class="brand">
					<span class="name">Maia City</span><span class="tag">Capital of Abundance</span>
				</p>
				<nav class="legal" aria-label="Account and legal">
					<a href={resolve('site-notice/')}>Site notice</a>
					<a href={resolve('privacy-policy/')}>Privacy</a>
					<button type="button" class="pill" onclick={onSignIn}>Sign in</button>
				</nav>
			</div>
			<button
				type="button"
				class="cta"
				style="width: {CTA_W}px; height: {ROW}px"
				onclick={onJoin}
				bind:this={ctaEl}
			>
				<svg class="cta-shape" viewBox="{-CTA_W / 2} {-ROW / 2} {CTA_W} {ROW}" aria-hidden="true">
					<path class="ring" d={ctaPath} /><path class="fill" d={ctaPath} />
				</svg>
				<span>Join the waitlist</span>
			</button>
			{#if shown.length}
				<nav
					class="socials"
					aria-label="Social media"
					bind:this={socialEl}
					style="width: {TRI_W}px; height: {TRI_H}px; transform: translate({snap.x}px, {snap.y}px)"
				>
					{#each shown as s, i (s.name)}
						<a
							href={s.href}
							aria-label="Maia City on {s.name}"
							target="_blank"
							rel="noopener"
							style="left: {socialLeft(i)}px; top: {socialTop(i)}px; width: {2 *
								R}px; height: {ROW}px"
						>
							<svg class="social-shape" viewBox="{-R} {-ROW / 2} {2 * R} {ROW}" aria-hidden="true">
								<path d={tilePath} />
							</svg>
							<svg
								class="social-icon"
								viewBox="0 0 24 24"
								aria-hidden="true"
								fill="none"
								stroke="currentColor"
								stroke-width="1.8"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								{#if s.name === 'YouTube'}
									<rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path
										d="M10 9.2v5.6l4.8-2.8Z"
										fill="currentColor"
									/>
								{:else if s.name === 'TikTok'}
									<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" /><path
										d="M14 3c.4 2.6 2.2 4.2 5 4.4"
									/>
								{:else if s.name === 'Instagram'}
									<rect x="3" y="3" width="18" height="18" rx="5" /><circle
										cx="12"
										cy="12"
										r="4"
									/><circle cx="17.3" cy="6.7" r="0.6" fill="currentColor" />
								{:else if s.name === 'X'}
									<path d="M4 4l16 16M20 4L4 20" />
								{:else}
									<rect x="3" y="3" width="18" height="18" rx="3" /><path
										d="M8 10.5V16M8 7.6v.1M11.5 16v-5.5M11.5 13c0-1.6 1-2.6 2.4-2.6s2.1 1 2.1 2.6V16"
									/>
								{/if}
							</svg>
						</a>
					{/each}
				</nav>
			{/if}
		</div>
	</div>
</main>

<style>
	.landing {
		--cream: #fff4dc;
		--gold: #ffcf6b;
		--sunflower: #f39a1e;
		--ground: #0c1830;
		position: relative;
		height: 100svh;
		min-height: 780px;
		overflow: hidden;
		background: var(--ground);
		color: var(--cream);
		font-family: 'Bricolage Grotesque Variable', system-ui, sans-serif;
	}
	.sky {
		position: absolute;
		inset: 0;
		opacity: 0;
		transition: opacity 0.4s ease-out;
	}
	.sky.shown {
		opacity: 1;
	}
	.sky :global(.dawn-scene) {
		display: block;
		width: 100%;
		height: 100%;
	}

	.corner {
		position: absolute;
		left: 0;
		bottom: 2px;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.brand {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 5px;
		font-family: 'Unbounded Variable', sans-serif;
		line-height: 1;
	}
	.name {
		font-weight: 600;
		font-size: 15px;
		letter-spacing: 0.02em;
	}
	.tag {
		font-weight: 300;
		font-size: 9px;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--gold);
	}

	/* Under the horizon: a faint hexagon grid that lights up brand yellow on hover, then fades. */
	.hexgrid {
		position: absolute;
		left: 0;
		top: calc(50% + 2px);
		width: 100%;
		height: calc(50% - 2px);
		-webkit-mask-image: linear-gradient(180deg, transparent, #000 90px);
		mask-image: linear-gradient(180deg, transparent, #000 90px);
	}
	.hexgrid svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	.hexgrid use {
		fill: rgba(255, 207, 107, 0);
		stroke: rgba(255, 244, 220, 0.07);
		stroke-width: 1;
		transition:
			fill 1.6s ease-out,
			stroke 1.6s ease-out;
	}
	.hexgrid use:hover {
		fill: rgba(255, 207, 107, 0.9);
		stroke: #ffcf6b;
		stroke-width: 1.5;
		transition: none;
	}

	/* The scene is drawn on a 1440 x 900 plan, centred and scaled to cover: the horizon and the
	   singularity always sit at 50% of the hero, and the words start just under its label. */
	.ground {
		--k: max(calc(100vw / 1440), calc(max(100svh, 780px) / 900));
		position: absolute;
		left: 56px;
		right: 56px;
		top: calc(50% + 110 * var(--k));
		bottom: 34px;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		pointer-events: none;
	}
	.ground :global(:is(a, button)) {
		pointer-events: auto;
	}
	.spread {
		flex: 1;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
		column-gap: 40px;
	}
	h1 {
		margin: 0;
		align-self: center;
		text-align: right;
		font-family: inherit;
		color: var(--cream);
		font-weight: 800;
		font-size: 46px;
		line-height: 0.95;
		letter-spacing: -0.045em;
	}
	h1 span,
	.lead span {
		color: var(--gold);
	}
	.rule {
		background: linear-gradient(
			180deg,
			var(--sunflower),
			rgba(255, 244, 220, 0.22) 40%,
			rgba(255, 244, 220, 0.22)
		);
	}
	.pitch {
		align-self: center;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.lead {
		margin: 0;
		font-weight: 700;
		font-size: 29px;
		line-height: 1.08;
		letter-spacing: -0.03em;
	}
	.sub {
		margin: 0;
		max-width: 470px;
		font-family: 'IBM Plex Mono', monospace;
		font-size: 13px;
		line-height: 1.65;
		opacity: 0.72;
	}

	.actions {
		position: relative;
		display: flex;
		justify-content: center;
		align-items: center;
		padding-top: 26px;
	}
	.cta {
		position: relative;
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		background: none;
		color: var(--ground);
		font-family: 'Unbounded Variable', sans-serif;
		font-weight: 500;
		font-size: 14px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		white-space: nowrap;
		transition: transform 0.15s;
	}
	.cta span {
		position: relative;
	}
	.cta-shape {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.cta-shape .fill {
		fill: var(--gold);
		filter: drop-shadow(0 0 16px rgba(255, 207, 107, 0.35));
		transition: fill 0.15s;
	}
	/* A hexagon ring that keeps rippling out of the button. */
	.cta-shape .ring {
		fill: none;
		stroke: var(--gold);
		stroke-width: 2;
		transform-box: fill-box;
		transform-origin: center;
		animation: ripple 2.2s ease-out infinite;
	}
	@keyframes ripple {
		0% {
			opacity: 0.75;
			transform: scale(1);
		}
		70%,
		100% {
			opacity: 0;
			transform: scale(1.12, 1.5);
		}
	}
	.cta:hover {
		transform: scale(1.04);
	}
	.cta:hover .fill {
		fill: #ffdb8f;
	}
	.cta:focus-visible {
		outline: none;
	}
	.cta:focus-visible .fill {
		stroke: var(--cream);
		stroke-width: 2.5;
	}
	@media (prefers-reduced-motion: reduce) {
		.cta-shape .ring {
			animation: none;
			opacity: 0;
		}
	}

	.legal {
		display: flex;
		gap: 18px;
		font-family: 'IBM Plex Mono', monospace;
		font-size: 11px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.legal a,
	.legal button {
		padding: 0;
		border: 0;
		background: none;
		color: rgba(255, 244, 220, 0.55);
		font: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
		text-decoration: none;
	}
	.legal {
		align-items: center;
	}
	.legal a:hover,
	.legal button:hover {
		color: var(--cream);
	}
	.legal .pill {
		height: 26px;
		padding: 0 12px;
		border: 1.5px solid rgba(255, 244, 220, 0.35);
		border-radius: 999px;
		color: var(--cream);
	}
	.legal .pill:hover {
		border-color: var(--cream);
	}
	.worlds {
		display: none;
	}
	.socials {
		position: absolute;
		right: 0;
		top: 50%;
		margin-top: -14px;
	}
	.socials a {
		position: absolute;
		display: grid;
		place-items: center;
		color: var(--cream);
		transition: color 0.2s;
	}
	.social-shape {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.social-shape path {
		fill: rgba(255, 207, 107, 0);
		stroke: rgba(255, 244, 220, 0.35);
		stroke-width: 1.5;
		transition:
			fill 0.2s,
			stroke 0.2s;
	}
	.socials a:hover,
	.socials a:focus-visible {
		color: var(--ground);
		outline: none;
	}
	.socials a:hover .social-shape path,
	.socials a:focus-visible .social-shape path {
		fill: var(--gold);
		stroke: var(--gold);
	}
	.social-icon {
		position: relative;
		width: 22px;
		height: 22px;
	}

	/* Phones and narrow windows: the scene on top, the words below it, scrolling. */
	@media (max-width: 1000px) {
		.landing {
			height: auto;
			min-height: 100svh;
			display: flex;
			flex-direction: column;
		}
		/* The whole scene at full width, both worlds in view, cropped to the band between the
		   captions (y 120) and the singularity's label (y 580) of the 1440 x 900 plan. */
		.sky {
			position: relative;
			inset: auto;
			aspect-ratio: 1440 / 460;
			overflow: hidden;
		}
		.sky :global(.dawn-scene) {
			height: auto;
			aspect-ratio: 1440 / 900;
			margin-top: calc(-120 / 1440 * 100%);
		}
		/* The horizon sits at y 450 of the plan, 330 below the crop's top edge. */
		.hexgrid {
			top: calc(100vw * 330 / 1440 + 2px);
			height: auto;
			bottom: 0;
		}
		.ground {
			position: relative;
			inset: auto;
			flex: 1;
			justify-content: center;
			padding: 28px 24px 32px;
			gap: 36px;
		}
		.spread {
			flex: none;
			grid-template-columns: 1fr;
			row-gap: 22px;
			text-align: center;
		}
		h1 {
			text-align: center;
			font-size: 32px;
		}
		.rule {
			display: none;
		}
		.lead {
			font-size: 20px;
		}
		.sub {
			margin: 0 auto;
		}
		.actions {
			flex-direction: column;
			gap: 22px;
			padding-top: 0;
		}
		.corner {
			position: static;
		}
		.socials {
			position: relative;
			top: auto;
			right: auto;
			margin-top: 0;
		}
		.corner {
			order: 3;
			align-items: center;
			text-align: center;
		}
		.brand {
			align-items: center;
		}
	}
	@media (max-width: 560px) {
		.sky :global(text[font-family^='Unbounded']) {
			display: none;
		}
		.worlds {
			display: grid;
			grid-template-columns: 1fr 1fr;
			gap: 12px;
			margin: 0;
			padding: 14px 20px 0;
			font-family: 'Unbounded Variable', sans-serif;
			font-size: 10px;
			line-height: 1.4;
			letter-spacing: 0.04em;
			text-transform: uppercase;
		}
		.worlds span:last-child {
			text-align: right;
			color: var(--gold);
		}
	}
</style>
