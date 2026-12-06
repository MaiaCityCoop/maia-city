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
			<h3>{STATE_LABEL[s]} <span>{inState(s).length}</span></h3>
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
								onclick={() => move(i, -1)}
								disabled={i.state === 'idea'}
								aria-label="Move left"
							>
								&larr;
							</button>
							<button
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
		align-items: center;
		gap: 0.8rem;
		margin-bottom: 0.8rem;
	}
	h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	.search {
		flex: 1;
		max-width: 320px;
	}
	.status {
		color: #a0a4ae;
		font-size: 0.85rem;
	}
	.status[data-status='live'] {
		color: #5fd38d;
	}
	.error {
		color: #ff7a7a;
	}
	.add {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}
	.add input {
		flex: 1;
	}
	.board {
		display: grid;
		grid-template-columns: repeat(7, minmax(150px, 1fr));
		gap: 0.6rem;
		overflow-x: auto;
		padding-bottom: 0.5rem;
	}
	section {
		background: #171a21;
		border: 1px solid #262a33;
		border-radius: 10px;
		padding: 0.6rem;
		min-height: 200px;
	}
	h3 {
		font-size: 0.85rem;
		margin: 0 0 0.5rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #c9cdd6;
	}
	h3 span {
		color: #6b7080;
	}
	article {
		background: #1f232c;
		border-radius: 8px;
		padding: 0.5rem;
		margin-bottom: 0.45rem;
	}
	.open {
		all: unset;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		cursor: pointer;
		width: 100%;
	}
	.open:focus-visible {
		outline: 2px solid #6cc4ff;
		border-radius: 4px;
	}
	.name {
		font-size: 0.72rem;
		color: #6b7080;
	}
	.title {
		font-size: 0.9rem;
	}
	.desc {
		font-size: 0.78rem;
		color: #a0a4ae;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		font-size: 0.72rem;
		color: #8a8f9c;
		margin-top: 0.35rem;
	}
	.actions {
		display: flex;
		gap: 0.3rem;
		margin-top: 0.35rem;
	}
	.actions button {
		font-size: 0.8rem;
		padding: 0.1rem 0.5rem;
	}
	@media (max-width: 700px) {
		.board {
			grid-template-columns: 1fr;
		}
	}
</style>
