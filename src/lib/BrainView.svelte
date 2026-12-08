<script lang="ts">
	// I-102: the shared brain, read only. Counts, a chip per kind, its list, and the open memory
	// beside it. Agents write the brain through MCP; nothing here takes input (G-5).
	import BackButton from './BackButton.svelte';
	import { errorText } from './error-text';
	import BrainDetail from './BrainDetail.svelte';
	import BrainScreens from './BrainScreens.svelte';
	import { op, since } from './intents.svelte';
	import * as b from './brain';

	let {
		kind,
		memory,
		onKind,
		onMemory
	}: {
		kind: b.Kind | b.Screen;
		memory: string | null;
		onKind: (k: b.Kind | b.Screen) => void;
		onMemory: (id: string | null) => void;
	} = $props();

	let s = $state<b.Summary | null>(null);
	let items = $state<b.Item[]>([]);
	let next = $state<string | null>(null);
	let filter = $state<b.Filter>('all');
	let sort = $state<b.Sort>('newest');
	/** I-113: the memory map, fetched as its own chunk only when opened. */
	let map = $state(false);
	let error = $state<string | null>(null);

	const fail = (e: unknown) => (error = errorText(e));
	const screen = $derived(
		(b.SCREENS as readonly string[]).includes(kind) ? (kind as b.Screen) : null
	);
	/** I-114: live refresh: every 20 s while the tab is visible and no further page is open. */
	let tick = $state(0);
	let paged = false;
	$effect(() => {
		const timer = setInterval(() => {
			if (!document.hidden && !paged) tick++;
		}, 20_000);
		return () => clearInterval(timer);
	});
	$effect(() => {
		void tick;
		op<b.Summary>('brain.summary').then((r) => (s = r), fail);
	});

	async function load(more = false) {
		if (screen) return;
		paged = more;
		const page = await op<b.Page>(
			'brain.list',
			b.listInput(kind as b.Kind, filter, sort, more ? next : null)
		);
		items = more ? [...items, ...page.items] : page.items;
		next = page.next;
	}
	$effect(() => {
		void tick;
		load().catch(fail);
	});

	const shown = $derived(kind === 'notes' ? b.waitingFirst(items as b.Note[]) : items);
	const m = (i: b.Item) => i as b.Memory;
</script>

<section class="hero">
	<p class="eyebrow">Maia City · Memory</p>
	<h2>Brain</h2>
	<p class="stats">
		<span><b>{b.kindCount(s, 'memories')}</b> memories</span>
		<span><b>{s?.links ?? 0}</b> links</span>
		<span><b>{s?.memories.standing ?? 0}</b> standing</span>
		<span><b>{s?.notes.waiting ?? 0}</b> waiting on you</span>
		{#if s?.newest_at}<span class="muted">newest {since(s.newest_at)}</span>{/if}
	</p>
</section>
{#if error}<p class="error" role="alert">{error}</p>{/if}

<div class="chips" role="group" aria-label="What to read">
	{#each b.KINDS as k (k)}
		<button class="chip" class:on={kind === k} onclick={() => onKind(k)}>
			{k} <span>{b.kindCount(s, k)}</span>
		</button>
	{/each}
	<span class="sep"></span>
	{#each b.SCREENS as k (k)}
		<button class="chip" class:on={kind === k} onclick={() => onKind(k)}>
			{k}
			{#if k === 'questions' || k === 'hours'}<span>{s?.[k] ?? 0}</span>{/if}
		</button>
	{/each}
</div>
{#if kind === 'memories'}
	<div class="chips small" role="group" aria-label="Which memories">
		{#each b.FILTERS as f (f)}
			<button class="chip" class:on={filter === f} onclick={() => (filter = f)}>{f}</button>
		{/each}
		<span class="sep"></span>
		{#each b.SORTS as o (o)}
			<button class="chip" class:on={sort === o} onclick={() => (sort = o)}>{o}</button>
		{/each}
		<span class="sep"></span>
		<button class="chip" class:on={map} onclick={() => (map = !map)}>map</button>
	</div>
	{#if map}
		{#await import('./BrainGraph.svelte') then Graph}
			<Graph.default {memory} onMemory={(id: string) => onMemory(id)} />
		{/await}
	{/if}
{/if}

{#if memory}<BackButton to="brain" onclick={() => onMemory(null)} />{/if}
<div class="split" class:open={memory}>
	{#if screen}
		<div><BrainScreens {screen} {tick} onMemory={(id) => onMemory(id)} /></div>
	{:else}<ul class="list">
			{#each shown as i (i.id)}
				<li>
					{#if kind === 'memories'}
						<button class="row" class:on={memory === i.id} onclick={() => onMemory(i.id)}>
							<span class="meta">
								{m(i).lesson ? 'lesson' : m(i).kind} · {m(i).domain} · {since(m(i).created_at)}
								· {b.by(m(i))}
								{#if m(i).standing}· standing{/if}
								{#if m(i).state !== 'active'}· {m(i).state}{/if}
							</span>
							<span class="text">{m(i).content}</span>
						</button>
					{:else if kind === 'beliefs'}
						{@const x = i as b.Belief}
						<div class="row">
							<span class="text strong">{x.content}</span>
							<span class="bar"><span style:width={b.pct(x.confidence)}></span></span>
							<span class="meta">Held at {b.pct(x.confidence)} · revised {x.revisions} times</span>
							{#if x.rests_on}
								<button class="link" onclick={() => onMemory(x.rests_on!.id)}>
									Rests on: {x.rests_on.content}
								</button>
							{/if}
						</div>
					{:else}
						{@const x = i as b.Journal & b.Note & b.Handoff}
						<div class="row" class:waiting={x.waiting}>
							<span class="meta">
								{b.by(x)} · {since(x.created_at)}
								{#if x.kind}· {x.kind}{/if}
								{#if x.mood}· {x.mood}{/if}
								{#if x.project}· {x.project}{/if}
							</span>
							<span class="text full">{x.text}</span>
						</div>
					{/if}
				</li>
			{:else}
				<li class="muted empty">Nothing here yet.</li>
			{/each}
			{#if next}<li><button onclick={() => load(true).catch(fail)}>More</button></li>{/if}
		</ul>{/if}
	{#if memory}
		{#key memory}
			<BrainDetail id={memory} onClose={() => onMemory(null)} onMemory={(id) => onMemory(id)} />
		{/key}
	{/if}
</div>

<style>
	.hero {
		margin: 0.2rem 0 0.9rem;
	}
	.hero .eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.1rem 0 0.4rem;
		font-size: clamp(1.8rem, 3vw, 2.4rem);
		line-height: 1;
	}
	.stats {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.4rem 1.2rem;
		margin: 0;
	}
	.stats b {
		font: 1.5rem var(--serif);
		font-weight: 400;
		color: var(--ink);
	}
	.muted {
		color: var(--muted);
	}
	.error {
		color: var(--red);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 0 0 0.6rem;
		text-transform: capitalize;
	}
	.chip span {
		color: var(--muted);
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.chip.on span {
		color: inherit;
	}
	.small .chip {
		font-size: 0.8rem;
	}
	.sep {
		width: 1px;
		background: var(--line);
		margin: 0 0.3rem;
	}
	.split {
		display: grid;
		gap: 1rem;
		align-items: start;
	}
	.split.open {
		grid-template-columns: minmax(0, 1fr) minmax(0, 26.5rem);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0.4rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	.row {
		all: unset;
		box-sizing: border-box;
		display: grid;
		gap: 0.25rem;
		width: 100%;
		padding: 0.7rem 0.9rem;
		border-radius: var(--radius-sm);
	}
	button.row {
		cursor: pointer;
	}
	button.row:hover,
	.row.on {
		background: var(--card-2);
	}
	.row.waiting {
		box-shadow: inset 3px 0 var(--amber);
	}
	.meta {
		font-size: 0.75rem;
		color: var(--muted);
	}
	.text {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		color: var(--text);
	}
	.text.full {
		display: block;
		white-space: pre-wrap;
	}
	.strong {
		font-weight: 500;
		color: var(--ink);
	}
	.bar {
		width: 7.5rem;
		height: 2px;
		background: var(--line);
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--navy);
	}
	.link {
		all: unset;
		cursor: pointer;
		font-size: 0.8rem;
		color: var(--navy);
	}
	.empty {
		padding: 1rem;
	}
	@media (max-width: 1100px) {
		.split.open {
			grid-template-columns: 1fr;
		}
	}
</style>
