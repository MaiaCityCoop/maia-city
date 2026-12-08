<script lang="ts">
	// I-145: the shared brain as Mnemos's notebook. A rail with the brain's state, its rooms and
	// their counts, and 'Open the mind'; one card with the room's list (for memories: the filter
	// tabs, the order and the count); and a pane beside it with the open memory, drawn as a
	// specimen. On a phone one pane shows at a time. It only reads; agents write the brain through
	// MCP, and nothing here takes input (G-5). Loaded only when opened (its own chunk).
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

<div class="notebook" class:reading={memory}>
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
	/* Mnemos's reading room (shared/room.css) in our paper and ink: five sizes on a 4px rhythm
	   (12 labels and dates, 13 support, 14 lists, 15 reading, 16+ statements), three inks, and
	   structure from space and tone, never divider lines. */
	.notebook {
		--ink-1: var(--ink);
		--ink-2: color-mix(in srgb, var(--text) 82%, var(--bg));
		--ink-3: var(--muted);
		--paper: var(--card-2);
		--hover: rgb(22 41 74 / 4%);
		--selected: rgb(22 41 74 / 7.5%);
		--btn: rgb(22 41 74 / 7%);
		--btn-hover: rgb(22 41 74 / 11%);
		--signal: var(--navy);
		--rail-w: 238px;
		--pane-w: 424px;
		--gap: 10px;
		display: flex;
		align-items: flex-start;
		font-size: 14px;
		line-height: 20px;
		letter-spacing: -0.006em;
		color: var(--ink-1);
	}
	button {
		font: inherit;
		color: inherit;
	}
	/* the rail: on the floor itself, who it is, what it holds, the facts and the way to the mind */
	.rail {
		position: sticky;
		top: 5.5rem;
		flex: none;
		width: var(--rail-w);
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		padding: 14px 12px 6px 8px;
	}
	.house {
		font-size: 10px;
		line-height: 1;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--ink-3);
	}
	.who {
		margin-top: 16px;
	}
	.name {
		font: 400 22px/26px var(--serif);
		letter-spacing: -0.015em;
		color: var(--ink-1);
	}
	.state-line {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		margin-top: 6px;
	}
	.state {
		color: var(--ink-2);
		text-wrap: balance;
	}
	.state b {
		font-weight: 500;
		color: var(--ink-1);
	}
	.dot {
		flex: none;
		margin-top: 6px;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: rgb(242 179 61 / calc(0.25 + 0.75 * var(--k)));
		box-shadow: 0 0 calc(2px + 10px * var(--k)) rgb(242 179 61 / calc(0.5 * var(--k)));
	}
	.dot.cold {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--ink-3);
	}
	.rooms {
		display: block;
		margin: 12px 0 0 -8px;
		padding: 12px 0 22px;
	}
	.room {
		all: unset;
		box-sizing: border-box;
		display: flex;
		align-items: baseline;
		gap: 8px;
		width: 100%;
		padding: 7px 8px 8px;
		border-radius: 7px;
		cursor: pointer;
		font-weight: 450;
		color: var(--ink-3);
		transition:
			color 0.3s,
			background 0.16s;
	}
	.room small {
		margin-left: auto;
		font-size: 12px;
		line-height: 16px;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	.room:hover:not([aria-current]) {
		background: var(--hover);
		color: var(--ink-1);
	}
	.room[aria-current] {
		color: var(--ink-1);
		background: var(--paper);
		box-shadow: 0 1px 2px rgb(22 41 74 / 12%);
	}
	.room.apart {
		margin-top: 12px;
	}
	.unread {
		align-self: center;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--amber);
	}
	.verify {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding-top: 16px;
		font-size: 12px;
		line-height: 16px;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	.verify .flag {
		color: var(--ink-1);
	}
	.to-mind {
		all: unset;
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 32px;
		margin-top: 12px;
		padding: 0 12px;
		border-radius: 8px;
		cursor: pointer;
		background: var(--navy);
		color: var(--navy-ink);
		font-size: 13px;
		font-weight: 500;
		box-shadow: inset 0 1px 0 rgb(255 255 255 / 24%);
		transition: transform 0.46s;
	}
	.to-mind:active {
		transform: scale(0.96);
		transition: transform 0.07s ease-out;
	}
	/* the card and the pane beside it */
	.desk {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: flex-start;
		gap: var(--gap);
	}
	.list,
	.pane {
		box-sizing: border-box;
		border-radius: 14px;
		background: var(--paper);
		box-shadow:
			0 0 0 0.5px rgb(22 41 74 / 6%),
			0 1px 3px rgb(22 41 74 / 5%),
			0 14px 34px rgb(22 41 74 / 5%);
	}
	.list {
		flex: 1;
		min-width: 0;
		min-height: 60vh;
		padding: 24px 38px 72px;
	}
	.pane {
		position: sticky;
		top: 5.5rem;
		flex: none;
		width: var(--pane-w);
		max-height: calc(100dvh - 7rem);
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.tools {
		position: sticky;
		top: 4.5rem;
		z-index: 2;
		margin: -12px -12px 0;
		padding: 12px;
		background: var(--paper);
	}
	.chips {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 2px;
		margin: 0 -8px;
	}
	.chips.order {
		margin-top: 4px;
	}
	.chip {
		all: unset;
		box-sizing: border-box;
		flex: none;
		height: 26px;
		padding: 4px 8px;
		border-radius: 6px;
		cursor: pointer;
		font-size: 13px;
		line-height: 18px;
		color: var(--ink-2);
		transition:
			color 0.16s,
			background 0.16s;
	}
	.chips.order .chip {
		font-size: 12px;
		color: var(--ink-3);
	}
	.chip:hover {
		color: var(--ink-1);
		background: var(--hover);
	}
	.chip[aria-pressed='true'] {
		color: var(--ink-1);
		background: var(--btn);
		box-shadow: inset 0 1px 0 rgb(255 255 255 / 50%);
	}
	.count {
		margin-left: auto;
		padding: 0 8px 0 12px;
		font-size: 12px;
		line-height: 16px;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	/* rows: open on the paper, a plate only under the hand; the plate reaches past the grid */
	.rows {
		list-style: none;
		display: grid;
		gap: 2px;
		margin: 12px -12px 0;
		padding: 0;
	}
	.rowb {
		all: unset;
		box-sizing: border-box;
		display: grid;
		gap: 2px;
		width: 100%;
		padding: 9px 11px 10px;
		border: 1px solid transparent;
		border-radius: 8px;
		cursor: pointer;
		transition: background 0.16s;
	}
	.rowb:hover {
		background: var(--hover);
	}
	.rowb:focus-visible {
		border-color: var(--signal);
	}
	.rowb[aria-current='true'],
	.rowb:active {
		background: var(--selected);
	}
	/* a row's meta line, here and in the pane: date, what it is, how often it came back */
	.notebook :global(.meta) {
		display: flex;
		flex-wrap: wrap;
		gap: 0 10px;
		font-size: 12px;
		line-height: 16px;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	.notebook :global(.meta .k) {
		color: var(--ink-2);
	}
	.words {
		color: var(--ink-1);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.belief,
	.entry {
		display: grid;
		gap: 4px;
		padding: 12px 11px 20px;
	}
	.statement {
		font-size: 16px;
		line-height: 24px;
		font-weight: 500;
		letter-spacing: -0.011em;
		max-width: 60ch;
	}
	.held {
		position: relative;
		margin-top: 8px;
		max-width: 120px;
		height: 2px;
		border-radius: 1px;
		background: rgb(22 41 74 / 18%);
	}
	.held i {
		position: absolute;
		inset: 0 auto 0 0;
		border-radius: 1px;
		background: var(--ink-3);
	}
	.sign {
		font-size: 12px;
		line-height: 16px;
		color: var(--ink-3);
	}
	.belief .rowb {
		margin: 4px -11px 0;
	}
	.text {
		max-width: 66ch;
		font-size: 15px;
		line-height: 24px;
		letter-spacing: -0.009em;
		white-space: pre-wrap;
	}
	.entry.waiting .meta .k:last-child {
		color: var(--amber-dark);
	}
	.empty {
		padding: 32px 11px;
		color: var(--ink-3);
	}
	.more {
		all: unset;
		cursor: pointer;
		margin: 12px 11px;
		color: var(--signal);
		font-size: 13px;
	}
	.list :global(.list) {
		background: none;
		box-shadow: none;
		padding: 0;
	}
	.error {
		color: var(--red);
	}
	/* too tight for the pane beside the list: it floats over the list's right edge */
	@media (max-width: 1319px) {
		.desk {
			position: relative;
		}
		.pane {
			position: fixed;
			top: 5.5rem;
			right: max(1.25rem, calc((100vw - 1400px) / 2 + 1.25rem));
			bottom: 1rem;
			z-index: 20;
			max-height: none;
			background: color-mix(in srgb, var(--paper) 94%, transparent);
			backdrop-filter: blur(26px);
			box-shadow:
				0 0 0 1px rgb(22 41 74 / 10%),
				0 18px 50px rgb(22 41 74 / 14%);
		}
	}
	/* a phone: the rail is the name and the rooms in a row, the card runs to the edges, and an
	   open memory covers the page (back is the round button) */
	@media (max-width: 759px) {
		.notebook {
			display: block;
		}
		.rail {
			position: static;
			width: auto;
			padding: 4px 0 0;
		}
		.rooms {
			display: flex;
			gap: 0;
			margin: 8px -1.25rem 0;
			padding: 4px 1.25rem 8px;
			overflow-x: auto;
			scrollbar-width: none;
		}
		.room {
			width: auto;
			flex: none;
			white-space: nowrap;
		}
		.room small {
			margin-left: 6px;
		}
		.room.apart {
			margin-top: 0;
		}
		.verify {
			flex-direction: row;
			flex-wrap: wrap;
			gap: 2px 12px;
			padding-top: 4px;
		}
		.to-mind {
			align-self: flex-start;
		}
		.desk {
			margin: 12px -1.25rem 0;
		}
		.list {
			border-radius: 14px 14px 0 0;
			padding: 16px 1.25rem 72px;
		}
		.tools {
			top: 4rem;
		}
		.pane {
			position: fixed;
			inset: 0;
			top: 0;
			z-index: 35;
			width: auto;
			max-height: none;
			border-radius: 0;
			background: var(--paper);
			backdrop-filter: none;
		}
		.reading .list {
			display: none;
		}
	}
</style>
