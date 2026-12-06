<script lang="ts">
	// Read-only: agents write through the MCP, people read and decide here.
	import { onDestroy, onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import { Board, since, STATE_HINT, STATE_LABEL, STATES, type State } from './intents.svelte';

	let { onOpen }: { onOpen: (name: string) => void } = $props();

	const board = new Board();
	let error = $state<string | null>(null);
	let now = $state(Date.now());
	const tick = setInterval(() => (now = Date.now()), 30_000);

	const inState = (s: State) => board.intents.filter((i) => i.state === s);
	const inFlight = $derived(board.intents.filter((i) => i.state !== 'live').length);
	const live = $derived(inState('live').length);

	onMount(async () => {
		try {
			await board.start();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	});
	onDestroy(() => {
		board.stop();
		clearInterval(tick);
	});
</script>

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

<ol class="pipeline" aria-label="Stages">
	{#each STATES as s, n (s)}
		<li data-state={s}>
			<span class="stage"><Icon name={s} size={16} /></span>
			<span class="count">{inState(s).length}</span>
			<span class="label"><span class="step">0{n + 1}</span> {STATE_LABEL[s]}</span>
		</li>
	{/each}
</ol>

<div class="board">
	{#each STATES as s (s)}
		<section class="column" data-state={s} aria-label={STATE_LABEL[s]}>
			<header>
				<span class="icon"><Icon name={s} size={15} /></span>
				<h3 class="eyebrow">{STATE_LABEL[s]}</h3>
				<span class="n">{inState(s).length}</span>
			</header>
			<p class="hint">{STATE_HINT[s]}</p>
			{#each inState(s) as i (i.id)}
				<article>
					<p class="eyebrow">I-{i.seq} · {since(i.state_since, now)}</p>
					<h4>{i.title}</h4>
					{#if i.description}<p class="desc">{i.description}</p>{/if}
					<footer>
						<span class="meta">
							{board.gatesOf(i.id)}
							{board.gatesOf(i.id) === 1 ? 'gate' : 'gates'}{#if i.pr_number}
								· PR #{i.pr_number}{/if}
						</span>
						<button
							class="round"
							aria-label={`Open I-${i.seq} ${i.title}`}
							onclick={() => onOpen(`I-${i.seq}`)}
						>
							<Icon name="arrow" size={15} />
						</button>
					</footer>
				</article>
			{/each}
		</section>
	{/each}
</div>

<style>
	.hero {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem 2rem;
		margin: 0.4rem 0 1rem;
	}
	.hero .eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.1rem 0 0.3rem;
		font-size: clamp(2.2rem, 4vw, 3.2rem);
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
		font-size: 2.2rem;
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
		margin: 0 0 0.8rem;
		padding: 0.6rem 0.9rem;
		display: grid;
		grid-template-columns: repeat(7, 1fr);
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
		width: 1.9rem;
		height: 1.9rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--card-2);
		border: 1px solid var(--line);
		color: var(--ink);
		flex: none;
	}
	.pipeline li[data-state='live'] .stage {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--amber);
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

	.board {
		display: grid;
		grid-template-columns: repeat(7, minmax(150px, 1fr));
		gap: 0.55rem;
		align-items: start;
		overflow-x: auto;
		padding-bottom: 0.4rem;
	}
	.column {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 0.65rem 0.5rem 0.5rem;
		min-height: 9rem;
	}
	.column header {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		margin: 0 0.25rem;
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
	.hint {
		margin: 0.15rem 0.25rem 0.55rem;
		font-size: 0.68rem;
		line-height: 1.3;
		color: var(--muted);
	}
	.column[data-state='live'] {
		background: var(--navy);
	}
	.column[data-state='live'] header,
	.column[data-state='live'] .n,
	.column[data-state='live'] h3 {
		color: var(--navy-ink);
	}
	.column[data-state='live'] .icon {
		color: var(--amber);
	}
	.column[data-state='live'] .hint {
		color: rgb(244 238 226 / 65%);
	}
	article {
		background: var(--card-2);
		border-radius: var(--radius-sm);
		padding: 0.55rem 0.6rem 0.5rem;
		margin-bottom: 0.4rem;
		box-shadow: 0 1px 2px rgb(22 41 74 / 5%);
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}
	article:hover {
		transform: translateY(-1px);
		box-shadow: var(--shadow);
	}
	article .eyebrow {
		margin: 0 0 0.2rem;
		font-size: 0.6rem;
	}
	h4 {
		margin: 0;
		font-family: var(--serif);
		font-weight: 400;
		font-size: 1rem;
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
	article footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 0.4rem;
	}
	.meta {
		font-size: 0.66rem;
		color: var(--muted);
	}
	article .round {
		width: 1.6rem;
		height: 1.6rem;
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
			grid-template-columns: 1fr;
		}
	}
</style>
