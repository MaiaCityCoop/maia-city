<script lang="ts">
	// I-145: the shared brain as Mnemos's notebook. A rail with the brain's state, its rooms and
	// their counts, and 'Open the mind'; one card with the room's list (for memories: the filter
	// tabs, the order and the count); and a pane beside it with the open memory, its date and
	// words first. On a phone one pane shows at a time. It only reads; agents write the brain through
	// MCP, and nothing here takes input (G-5). Loaded only when opened (its own chunk).
	import BackButton from './BackButton.svelte';
	import { errorText } from './error-text';
	import BrainDetail from './BrainDetail.svelte';
	import BrainScreens from './BrainScreens.svelte';
	import { op, since } from './intents.svelte';
	import * as b from './brain';
	import './brain-notebook.css';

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
	/** I-113: the mind (the memory map), fetched as its own chunk only when opened. */
	let mind = $state(false);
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
	/** How warm the brain is: 1 just after a memory was kept, cold after two days. */
	const warmth = $derived(
		s?.newest_at ? Math.max(0, 1 - (Date.now() - Date.parse(s.newest_at)) / 172_800_000) : 0
	);
	const upkeep = $derived(b.nextUpkeep(s?.last_cycle_at ?? null));

	function open(room: b.Room) {
		mind = false;
		onKind(room);
	}
	function step(by: -1 | 1) {
		const at = shown.findIndex((i) => i.id === memory);
		const to = shown[at + by];
		if (to && kind === 'memories') onMemory(to.id);
	}
	function toMind(id: string | null) {
		mind = true;
		if (id) onMemory(id);
	}
	function keys(e: KeyboardEvent) {
		const t = e.target as HTMLElement | null;
		if (!memory || t?.closest('input, textarea') || t?.isContentEditable) return;
		if (e.key === 'Escape') onMemory(null);
		else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			step(e.key === 'ArrowDown' ? 1 : -1);
		}
	}
</script>

<svelte:window onkeydown={keys} />

<div class="notebook" class:reading={memory} aria-busy={!s && !error}>
	<header class="rail">
		<div class="house">Maia City</div>
		<div class="who">
			<div class="name">The shared brain</div>
			<div class="state-line">
				<span class="dot" class:cold={warmth === 0} style:--k={warmth} aria-hidden="true"></span>
				<div class="state">
					{#if s?.newest_at}<b>{warmth > 0 ? 'Still warm' : 'Gone cold'}</b> · a memory kept {since(
							s.newest_at
						)} ago{:else}Reading its memory{/if}
				</div>
			</div>
		</div>
		<nav class="rooms" aria-label="What it holds">
			{#each b.ROOMS as r (r)}
				{@const n = b.roomCount(s, r)}
				<button
					class="room"
					class:apart={r === 'settings'}
					aria-current={kind === r && !mind ? 'page' : undefined}
					onclick={() => open(r)}
				>
					<span>{b.ROOM_LABEL[r]}</span>
					{#if r === 'notes' && s?.notes.waiting}<span class="unread" aria-label="waiting on you"
						></span>{/if}
					{#if n !== null}<small>{n}</small>{/if}
				</button>
			{/each}
		</nav>
		<div class="verify">
			<span>{s?.links ?? 0} links · {s?.memories.standing ?? 0} standing</span>
			<span class:flag={s?.notes.waiting}>{s?.notes.waiting ?? 0} waiting on you</span>
			<span class:flag={upkeep.overdue}>
				{s?.last_cycle_at
					? `upkeep ${since(s.last_cycle_at)} ago${upkeep.overdue ? ', overdue' : ''}`
					: 'upkeep has not run yet'}
			</span>
		</div>
		<button
			class="to-mind"
			aria-pressed={mind}
			onclick={() => (mind ? (mind = false) : toMind(null))}
		>
			{mind ? 'Back to the notebook' : 'Open the mind'}
		</button>
	</header>

	<div class="desk">
		<section class="list" aria-label={b.ROOM_LABEL[kind as b.Room]}>
			{#if error}<p class="error" role="alert">{error}</p>{/if}
			{#if mind}
				{#await import('./BrainGraph.svelte') then Graph}
					<Graph.default {memory} onMemory={(id: string) => onMemory(id)} />
				{/await}
			{:else if screen}
				<BrainScreens {screen} {tick} onMemory={(id) => onMemory(id)} />
			{:else}
				{#if kind === 'memories'}
					<div class="tools">
						<div class="chips" role="group" aria-label="Which memories">
							{#each b.FILTERS as f (f)}
								<button class="chip" aria-pressed={filter === f} onclick={() => (filter = f)}>
									{b.FILTER_LABEL[f]}
								</button>
							{/each}
							<span class="count">
								{b.countLine(b.filterCount(s, filter), b.filterCount(s, 'all'))}
							</span>
						</div>
						<div class="chips order" role="group" aria-label="Order">
							{#each b.SORTS as o (o)}
								<button class="chip" aria-pressed={sort === o} onclick={() => (sort = o)}>
									{b.SORT_LABEL[o]}
								</button>
							{/each}
						</div>
					</div>
				{/if}
				<ul class="rows">
					{#each shown as i (i.id)}
						<li>
							{#if kind === 'memories'}
								<button
									class="rowb"
									aria-current={memory === i.id ? 'true' : undefined}
									onclick={() => onMemory(i.id)}
								>
									<span class="meta">
										{#each b.rowMeta(m(i)) as x, j (x)}<span class:k={j > 0}>{x}</span>{/each}
									</span>
									<span class="words">{m(i).content}</span>
								</button>
							{:else if kind === 'beliefs'}
								{@const x = i as b.Belief}
								<div class="belief">
									<span class="statement">{x.content}</span>
									<span class="held"><i style:width={b.pct(x.confidence)}></i></span>
									<span class="sign">
										Held at {b.pct(x.confidence)} · revised {x.revisions} times
									</span>
									{#if x.rests_on}
										<button class="rowb" onclick={() => onMemory(x.rests_on!.id)}>
											<span class="meta"><span>rests on</span></span>
											<span class="words">{x.rests_on.content}</span>
										</button>
									{/if}
								</div>
							{:else}
								{@const x = i as b.Journal & b.Note & b.Handoff}
								<div class="entry" class:waiting={x.waiting}>
									<span class="meta">
										<span>{b.shortDay(x.created_at)}</span>
										<span class="k">{b.by(x)}</span>
										{#if x.kind}<span class="k">{x.kind}</span>{/if}
										{#if x.mood}<span>mood, in its words: {x.mood}</span>{/if}
										{#if x.project}<span>{x.project}</span>{/if}
										{#if x.waiting}<span class="k">waiting on you</span>{/if}
									</span>
									<span class="text">{x.text}</span>
								</div>
							{/if}
						</li>
					{:else}
						<li class="empty">
							{kind === 'memories' && filter !== 'all'
								? 'Nothing in its memory matches that.'
								: 'Nothing here yet.'}
						</li>
					{/each}
					{#if next}<li>
							<button class="more" onclick={() => load(true).catch(fail)}>More</button>
						</li>{/if}
				</ul>
			{/if}
		</section>
		{#if memory}
			<aside class="pane">
				{#key memory}
					<BrainDetail
						id={memory}
						onClose={() => onMemory(null)}
						onMemory={(id) => onMemory(id)}
						onStep={step}
						onMind={(id) => toMind(id)}
					/>
				{/key}
			</aside>
		{/if}
	</div>
</div>
{#if memory}<BackButton to="brain" onclick={() => onMemory(null)} />{/if}

<style>
	/* a phone: one pane at a time (the rest of the look is in brain-notebook.css) */
	/* a phone: the rail is the name and the rooms in a row, the card runs to the edges, and an
		   open memory covers the page (back is the round button) */
	@media (max-width: 759px) {
		.notebook {
			display: block;
		}
		.notebook .rail {
			position: static;
			width: auto;
			padding: 4px 0 0;
		}
		.notebook .rooms {
			display: flex;
			gap: 0;
			margin: 8px -1.25rem 0;
			padding: 4px 1.25rem 8px;
			overflow-x: auto;
			scrollbar-width: none;
		}
		.notebook .room {
			width: auto;
			flex: none;
			white-space: nowrap;
		}
		.notebook .room small {
			margin-left: 6px;
		}
		.notebook .room.apart {
			margin-top: 0;
		}
		.notebook .verify {
			flex-direction: row;
			flex-wrap: wrap;
			gap: 2px 12px;
			padding-top: 4px;
		}
		.notebook .to-mind {
			align-self: flex-start;
		}
		.notebook .desk {
			margin: 12px -1.25rem 0;
		}
		.notebook .list {
			border-radius: var(--radius) var(--radius) 0 0;
			padding: 16px 1.25rem 72px;
		}
		.notebook .list .tools {
			top: 4rem;
		}
		.notebook .pane {
			position: fixed;
			inset: 0;
			top: 0;
			z-index: var(--z-pane-over);
			width: auto;
			max-height: none;
			border-radius: 0;
			background: var(--card);
			backdrop-filter: none;
		}
		.notebook.reading .list {
			display: none;
		}
	}
</style>
