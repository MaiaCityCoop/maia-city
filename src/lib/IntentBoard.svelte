<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { Me } from './api';
	import { Board, since, STATE_LABEL, STATES, type IntentCard, type State } from './intents.svelte';

	let { me, onOpen }: { me: Me; onOpen: (name: string) => void } = $props();
	const isAdmin = $derived(me.role === 'admin');

	const board = new Board();
	let newTitle = $state('');
	let query = $state('');
	let error = $state<string | null>(null);
	let now = $state(Date.now());
	const tick = setInterval(() => (now = Date.now()), 30_000);

	const visible = $derived(
		board.intents.filter((i) => {
			const q = query.trim().toLowerCase();
			return !q || `i-${i.seq} ${i.title} ${i.description}`.toLowerCase().includes(q);
		})
	);
	const inState = (s: State) => visible.filter((i) => i.state === s);

	async function act(fn: () => Promise<unknown>) {
		error = null;
		try {
			await fn();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	function move(i: IntentCard, dir: -1 | 1) {
		const next = STATES[STATES.indexOf(i.state as (typeof STATES)[number]) + dir];
		if (next) act(() => board.write('intent.move', { intent: i.id, state: next }));
	}

	onMount(() => act(() => board.start()));
	onDestroy(() => {
		board.stop();
		clearInterval(tick);
	});
</script>

<div class="bar">
	<h2>Intents</h2>
	<input class="search" bind:value={query} placeholder="Search" aria-label="Search intents" />
	<span class="status" data-status={board.status}>
		{board.status}{#if !isAdmin}
			· read only{/if}
	</span>
</div>
{#if board.error || error}<p class="error" role="alert">{board.error ?? error}</p>{/if}

{#if isAdmin}
	<form
		class="add"
		onsubmit={(e) => {
			e.preventDefault();
			const title = newTitle.trim();
			newTitle = '';
			if (title) act(() => board.write('intent.create', { id: crypto.randomUUID(), title }));
		}}
	>
		<input bind:value={newTitle} placeholder="New idea" maxlength="120" />
		<button type="submit">Add</button>
	</form>
{/if}

<div class="board">
	{#each STATES as s (s)}
		<section data-state={s}>
			<h3 class="eyebrow">{STATE_LABEL[s]} <span>{inState(s).length}</span></h3>
			{#each inState(s) as i (i.id)}
				<article>
					<button class="open" onclick={() => onOpen(`I-${i.seq}`)}>
						<span class="name">I-{i.seq}</span>
						<span class="title">{i.title}</span>
						{#if i.description}<span class="desc">{i.description}</span>{/if}
					</button>
					<div class="meta">
						<span class="gates" title="gates referenced">
							{board.gatesOf(i.id)} gates
						</span>
						{#if i.pr_number}<span>PR #{i.pr_number}</span>{/if}
						<span title="in this state for">{since(i.state_since, now)}</span>
					</div>
					{#if isAdmin}
						<div class="actions">
							<button
								class="round"
								onclick={() => move(i, -1)}
								disabled={i.state === 'idea'}
								aria-label="Move left"
							>
								&larr;
							</button>
							<button
								class="round"
								onclick={() => move(i, 1)}
								disabled={i.state === 'live'}
								aria-label="Move right"
							>
								&rarr;
							</button>
						</div>
					{/if}
				</article>
			{/each}
		</section>
	{/each}
</div>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1rem;
	}
	h2 {
		margin: 0;
		font-size: 2.6rem;
		line-height: 1;
	}
	.search {
		flex: 1;
		max-width: 360px;
	}
	.status {
		color: var(--muted);
		font-size: 0.85rem;
	}
	.status[data-status='live'] {
		color: var(--green);
	}
	.error {
		color: var(--red);
	}
	.add {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 1.2rem;
	}
	.add input {
		flex: 1;
		padding: 0.7rem 1rem;
	}
	.board {
		display: grid;
		grid-template-columns: repeat(7, minmax(150px, 1fr));
		gap: 0.9rem;
		overflow-x: auto;
		padding-bottom: 0.5rem;
	}
	section {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 1.1rem 0.8rem 0.8rem;
		min-height: 260px;
	}
	section[data-state='live'] {
		background: var(--navy);
	}
	section[data-state='live'] h3 {
		color: var(--navy-ink);
		opacity: 0.8;
	}
	h3 {
		margin: 0 0.3rem 0.8rem;
	}
	h3 span {
		margin-left: 0.3rem;
		opacity: 0.6;
	}
	article {
		background: var(--card-2);
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		padding: 0.8rem;
		margin-bottom: 0.6rem;
	}
	.open {
		all: unset;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		cursor: pointer;
		width: 100%;
	}
	.open:focus-visible {
		outline: 2px solid var(--amber);
		border-radius: 6px;
	}
	.name {
		font-size: 0.7rem;
		letter-spacing: 0.14em;
		color: var(--muted);
	}
	.title {
		font-family: var(--serif);
		font-size: 1.15rem;
		line-height: 1.2;
		color: var(--ink);
	}
	.desc {
		font-size: 0.82rem;
		color: var(--muted);
		line-height: 1.4;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		font-size: 0.74rem;
		color: var(--muted);
		margin-top: 0.5rem;
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.4rem;
		margin-top: 0.5rem;
	}
	.actions .round {
		width: 2rem;
		height: 2rem;
		font-size: 0.9rem;
	}
	@media (max-width: 700px) {
		.board {
			grid-template-columns: 1fr;
		}
		h2 {
			font-size: 2rem;
		}
	}
</style>
