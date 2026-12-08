<script lang="ts">
	import { errorText } from './error-text';
	// The home and the only way into an app (I-154): one compact tile per app the person may open
	// (icon, title, one count line) in a responsive grid. The tiles come from the one registry,
	// apps.ts, for the person's role; the nav pill's home button leads back here.
	import { onMount } from 'svelte';
	import { appsFor, type AppView } from './apps';
	import Icon from './Icon.svelte';
	import { op } from './intents.svelte';
	import type { Column } from './content';

	let { role, onGo }: { role: string; onGo: (view: AppView) => void } = $props();
	const apps = $derived(appsFor(role));

	type Summary = {
		intents: Record<string, number>;
		/** I-75: by what they point at, as the Resources page groups them. */
		resources: Record<'file' | 'link' | 'intent', number>;
		trace: number;
		gates: number;
		/** I-139: stories by the column they sit in, and the posts that are live. */
		stories: { columns: Record<Column, number>; posted: number };
	};
	let s = $state<Summary | null>(null);
	let error = $state<string | null>(null);

	const sum = (o: Record<string, number> | undefined, keys?: string[]) =>
		Object.entries(o ?? {})
			.filter(([k]) => !keys || keys.includes(k))
			.reduce((n, [, v]) => n + v, 0);

	/** The tile's one count line; an app without a count of its own says what it holds. */
	function count(view: AppView, note: string): string {
		if (!s) return note;
		if (view === 'intents')
			return `${sum(s.intents, ['idea', 'defined', 'working', 'merged', 'proposal', 'shipping'])} in flight`;
		if (view === 'resources') return `${sum(s.resources)} resources`;
		if (view === 'gates') return `${s.gates} gates`;
		if (view === 'stories') return `${sum(s.stories.columns)} stories · ${s.stories.posted} live`;
		return note;
	}

	onMount(async () => {
		if (role !== 'admin') return;
		try {
			s = await op<Summary>('dashboard.summary');
		} catch (e) {
			error = errorText(e);
		}
	});
</script>

<section class="hero">
	<p class="eyebrow">Maia City</p>
	<h2>Dashboard</h2>
</section>
{#if error}<p class="error" role="alert">{error}</p>{/if}

<div class="grid">
	{#each apps as app (app.view)}
		<button
			class="tile"
			data-app={app.view}
			onclick={() => onGo(app.view)}
			aria-label="Open {app.title.toLowerCase()}"
		>
			<span class="icon"><Icon name={app.icon} size={22} /></span>
			<span class="title">{app.title}</span>
			<span class="count">{count(app.view, app.note)}</span>
		</button>
	{/each}
</div>

<style>
	.hero {
		margin: 0.2rem 0 0.9rem;
	}
	.hero .eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.1rem 0 0;
		font-size: clamp(1.8rem, 3vw, 2.4rem);
		line-height: 1;
	}
	.error {
		color: var(--red);
	}
	/* As many tiles a row as fit, never narrower than a thumb's reach. */
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(9.5rem, 100%), 1fr));
		gap: 0.75rem;
	}
	.tile {
		all: unset;
		box-sizing: border-box;
		cursor: pointer;
		min-width: 0;
		display: grid;
		gap: 0.35rem;
		align-content: start;
		padding: 0.9rem 1rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
		transition: transform 0.15s ease;
	}
	.tile:hover {
		transform: translateY(-2px);
	}
	.tile:focus-visible {
		outline: 2px solid var(--amber);
		outline-offset: 3px;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 2.4rem;
		height: 2.4rem;
		border-radius: 50%;
		background: var(--amber);
		color: var(--amber-ink);
	}
	.title {
		font-family: var(--serif);
		font-size: 1.35rem;
		line-height: 1.1;
		color: var(--ink);
		overflow-wrap: anywhere;
	}
	.count {
		font-size: 0.85rem;
		color: var(--muted);
		overflow-wrap: anywhere;
	}
</style>
