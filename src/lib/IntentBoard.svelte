<script lang="ts">
	// Read-only: agents write through the MCP, people read and decide here.
	import { onDestroy, onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import { Board, op, since } from './intents.svelte';
	import { COLUMN_HINT, COLUMN_LABEL, COLUMNS, columnOf, type Column } from './stages';

	let { onOpen, onGate }: { onOpen: (name: string) => void; onGate: (name: string) => void } =
		$props();

	/** I-56: what waits for a person, asked here instead of in a chat. */
	type Decisions = {
		gates: { gate_id: string; name: string; title: string; def_hash: string }[];
		intents: { id: string; name: string; title: string; question: string }[];
	};
	let decisions = $state<Decisions>({ gates: [], intents: [] });
	const loadDecisions = () =>
		op<Decisions>('decision.list')
			.then((d) => (decisions = d))
			.catch(() => {});

	const board = new Board();
	let error = $state<string | null>(null);
	let now = $state(Date.now());
	const tick = setInterval(() => {
		now = Date.now();
		loadDecisions();
	}, 30_000);

	/** Cards per column (I-43): delegated or claimed ideas under Delegated. */
	const inColumn = (col: Column) =>
		board.intents.filter((i) => columnOf(i, !!board.claimOf(i.id, now)) === col);
	const inFlight = $derived(board.intents.filter((i) => i.state !== 'live').length);
	const live = $derived(inColumn('live').length);

	onMount(() => {
		loadDecisions();
		try {
			board.start();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	});
	onDestroy(() => {
		board.stop();
		clearInterval(tick);
	});
</script>

<!-- I-48: the board fills the viewport; each column scrolls on its own, never the page. -->
<div class="intents">
	<section class="hero">
		<div class="lead">
			<p class="eyebrow">Maia City · Intent board</p>
			<h2>Intents</h2>
			<p class="sub">
				Every piece of work, from the first idea to live. Agents write it, people decide.
			</p>
		</div>
		<div class="stats">
			<div class="stat"><span class="num">{inFlight}</span><span>in flight</span></div>
			<div class="stat"><span class="num live">{live}</span><span>live</span></div>
			<p class="status" data-status={board.status}><span class="pulse"></span>{board.status}</p>
		</div>
	</section>
	{#if board.error || error}<p class="error" role="alert">{board.error ?? error}</p>{/if}

	{#if decisions.gates.length || decisions.intents.length}
		<section class="decisions" aria-label="Waiting for a person">
			<h3 class="eyebrow">Waiting for a person</h3>
			<ul>
				{#each decisions.gates as d (d.def_hash)}
					<li>
						<button class="link" onclick={() => onGate(d.name)}>
							{d.name}
							{d.title}: a new test waits for approval
						</button>
					</li>
				{/each}
				{#each decisions.intents as d (d.id)}
					<li>
						<button class="link" onclick={() => onOpen(d.name)}>{d.name}: {d.question}</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<ol class="pipeline" aria-label="Stages">
		{#each COLUMNS as s, n (s)}
			<li data-state={s}>
				<span class="stage"><Icon name={s} size={16} /></span>
				<span class="count">{inColumn(s).length}</span>
				<span class="label"><span class="step">0{n + 1}</span> {COLUMN_LABEL[s]}</span>
			</li>
		{/each}
	</ol>

	<div class="board">
		{#each COLUMNS as s (s)}
			<section class="column" data-state={s} aria-label={COLUMN_LABEL[s]}>
				<header title={COLUMN_HINT[s]}>
					<span class="icon"><Icon name={s} size={15} /></span>
					<h3 class="eyebrow">{COLUMN_LABEL[s]}</h3>
					<span class="n">{inColumn(s).length}</span>
				</header>
				{#each inColumn(s) as i (i.id)}
					{@const c = board.claimOf(i.id, now)}
					<button
						class="card"
						aria-label={`Open I-${i.seq} ${i.title}`}
						onclick={() => onOpen(`I-${i.seq}`)}
					>
						<span class="eyebrow">I-{i.seq} · {since(i.state_since, now)}</span>
						<span class="title">{i.title}</span>
						{#if i.description}<span class="desc">{i.description}</span>{/if}
						{#if i.queued_at}
							<span class="claim" title="GitHub's merge queue is testing its PR on top of main">
								queued to merge · {since(i.queued_at, now)}
							</span>
						{/if}
						{#if i.needs_decision}
							<span class="decision" title="Waits for a person's decision (intent.decide)">
								<Icon name="stop" size={12} /> Needs a decision: {i.needs_decision}
							</span>
						{/if}
						{#if i.delegate_to && !c}
							<span class="claim">
								delegated to {i.delegate_to === 'claude' ? 'Claude' : i.delegate_to}
							</span>
						{/if}
						{#if c}
							<span
								class="claim"
								title={`Lease until ${new Date(c.expires_at).toLocaleTimeString()}`}
							>
								{c.agent ?? c.actor} · {since(c.claimed_at, now)}
							</span>
						{/if}
						<span class="foot">
							<span class="meta">
								{board.gatesOf(i.id)}
								{board.gatesOf(i.id) === 1 ? 'gate' : 'gates'}{#if i.pr_number}
									· PR #{i.pr_number}{/if}
							</span>
						</span>
					</button>
				{/each}
			</section>
		{/each}
	</div>
</div>

<style>
	.decisions {
		border: 1px solid var(--red);
		border-radius: 0.6rem;
		padding: 0.6rem 0.9rem;
		margin-bottom: 0.8rem;
	}
	.decisions ul {
		margin: 0.3rem 0 0;
		padding: 0;
		list-style: none;
	}
	.decisions .link {
		all: unset;
		cursor: pointer;
		font-size: 0.85rem;
		color: var(--ink);
	}
	.decision {
		display: flex;
		gap: 0.3rem;
		align-items: baseline;
		font-size: 0.78rem;
		color: var(--red);
	}
	.claim {
		font-size: 0.78rem;
		color: var(--amber-ink);
	}
	.hero {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem 2rem;
		margin: 0.2rem 0 0.7rem;
	}
	.hero .eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.1rem 0 0.3rem;
		font-size: clamp(1.8rem, 3vw, 2.4rem);
		line-height: 1;
	}
	.sub {
		margin: 0;
		font-size: 0.95rem;
		color: var(--muted);
	}
	.stats {
		display: flex;
		align-items: baseline;
		gap: 1.4rem;
	}
	.stat {
		display: flex;
		align-items: baseline;
		gap: 0.35rem;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.num {
		font-family: var(--serif);
		font-size: 1.7rem;
		line-height: 1;
		color: var(--ink);
	}
	.num.live {
		color: var(--green);
	}
	.status {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		margin: 0;
		font-size: 0.7rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.pulse {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: var(--muted);
	}
	.status[data-status='live'] {
		color: var(--green);
	}
	.status[data-status='live'] .pulse {
		background: var(--green);
		box-shadow: 0 0 0 3px rgb(62 138 58 / 18%);
	}
	.error {
		color: var(--red);
	}

	/* The seven stages as one slim line of stations. */
	.pipeline {
		list-style: none;
		margin: 0 0 0.6rem;
		padding: 0.4rem 0.7rem;
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}
	.pipeline li {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		position: relative;
	}
	.pipeline li + li::before {
		content: '';
		position: absolute;
		left: -0.6rem;
		width: 1.2rem;
		border-top: 1.5px dashed var(--line);
	}
	.stage {
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--card-2);
		border: 1px solid var(--line);
		color: var(--ink);
		flex: none;
	}
	.count {
		font-family: var(--serif);
		font-size: 1.25rem;
		line-height: 1;
		color: var(--ink);
	}
	.label {
		font-size: 0.62rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--muted);
		white-space: nowrap;
	}
	.step {
		color: var(--amber-dark);
	}

	.intents {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.board {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: repeat(8, minmax(150px, 1fr));
		gap: 0.45rem;
		align-items: stretch;
		overflow-x: auto;
		overflow-y: hidden;
		padding-bottom: 0.4rem;
	}
	.column {
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 0 0.4rem 0.4rem;
	}
	.column header {
		position: sticky;
		top: 0;
		z-index: 1;
		padding-top: 0.5rem;
		background: var(--card);
		display: flex;
		align-items: center;
		gap: 0.35rem;
		margin: 0 0.25rem 0.45rem;
		color: var(--ink);
	}
	.column h3 {
		margin: 0;
		flex: 1;
		font-size: 0.64rem;
	}
	.n {
		font-family: var(--serif);
		font-size: 1.05rem;
		color: var(--ink);
	}
	.card {
		all: unset;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		width: 100%;
		cursor: pointer;
		background: var(--card-2);
		border-radius: var(--radius-sm);
		padding: 0.45rem 0.55rem;
		margin-bottom: 0.35rem;
		box-shadow: 0 1px 2px rgb(22 41 74 / 5%);
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}
	.card:hover {
		transform: translateY(-1px);
		box-shadow: var(--shadow);
	}
	.card:focus-visible {
		outline: 2px solid var(--amber);
		outline-offset: 2px;
	}
	.card .eyebrow {
		margin: 0 0 0.2rem;
		font-size: 0.6rem;
	}
	.title {
		margin: 0;
		font-family: var(--serif);
		font-weight: 400;
		font-size: 0.95rem;
		line-height: 1.2;
		color: var(--ink);
	}
	.desc {
		margin: 0.25rem 0 0;
		font-size: 0.74rem;
		line-height: 1.4;
		color: var(--muted);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 0.3rem;
	}
	.meta {
		font-size: 0.66rem;
		color: var(--muted);
	}
	@media (max-width: 1100px) {
		.label {
			display: none;
		}
	}
	@media (max-width: 760px) {
		.pipeline {
			grid-template-columns: repeat(4, 1fr);
			row-gap: 0.5rem;
		}
		.pipeline li::before {
			display: none;
		}
		.board {
			grid-template-columns: repeat(8, 85vw);
			scroll-snap-type: x mandatory;
		}
		.column {
			scroll-snap-align: start;
		}
	}
</style>
