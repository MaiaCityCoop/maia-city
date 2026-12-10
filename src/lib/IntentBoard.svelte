<script lang="ts">
	// Read-only but for one button: agents write through the MCP; people read, and sign the
	// Proposal column for live (I-11). I-327: the columns are a <KanbanBoard>; what the cards add
	// (decisions, progress, waits) comes through query(), every 30 s while the tab is visible.
	import { op, query } from './data.svelte';
	import { ago, clock } from './format';
	import { onDestroy, onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import IntentRefs from './IntentRefs.svelte';
	import KanbanBoard from './KanbanBoard.svelte';
	import SignRelease from './SignRelease.svelte';
	import { Board } from './intents.svelte';
	import ProgressBar from './ProgressBar.svelte';
	import { progress, type Counts } from './progress';
	import { COLUMN_HINT, COLUMN_LABEL, COLUMNS, columnOf, type Column } from './stages';
	import { waitingReason } from '../../api/shared';

	let { onOpen }: { onOpen: (name: string) => void } = $props();

	const EVERY = 30_000;
	/** I-56: what waits for a person, asked here instead of in a chat. */
	type Decisions = {
		intents: { id: string; name: string; title: string; question: string }[];
	};
	const decisions = query(() => op<Decisions>('decision.list'), { every: EVERY });
	/** I-87: each card's progress (gates and todos together). I-61, I-220: what each open PR
	 * waits on comes live from the board (board.prs), pushed as GitHub's webhook reports it. */
	const counts = query(() => op<Record<string, Counts>>('intent.progress'), { every: EVERY });
	/** I-260: what each unlanded intent still waits for (its needs), by id. */
	const needs = query(() => op<Record<string, string>>('intent.waits'), { every: EVERY });
	const waits = $derived(needs.value ?? {});
	const NONE: Counts = { gates: 0, green: 0, todos: 0, done: 0 };
	/** The clock the cards' ages and leases read: the time of the last progress answer. */
	const now = $derived.by(() => (void counts.value, Date.now()));
	const waiting = $derived(
		(decisions.value?.intents ?? []).map((d) => ({ ...d, title: d.question }))
	);

	const board = new Board();

	/** I-70: Live folds into a narrow strip; collapsed unless this browser remembers it open. */
	const LIVE_KEY = 'maia.board.live';
	let liveOpen = $state(false);
	const setLive = (open: boolean) => {
		liveOpen = open;
		localStorage.setItem(LIVE_KEY, open ? 'open' : 'closed');
	};

	/** I-291: the intents the pending release's review shows as its own cards. */
	let carried = $state<string[]>([]);

	/** Cards per column (I-43, I-58): delegated ideas under Waiting, claimed ones under Define. */
	const inColumn = (col: Column) =>
		board.intents.filter((i) => columnOf(i, !!board.claimOf(i.id, now)) === col);

	onMount(() => {
		liveOpen = localStorage.getItem(LIVE_KEY) === 'open';
		board.start();
	});
	onDestroy(() => board.stop());
</script>

<!-- I-48: the board fills the viewport; each column scrolls on its own, never the page.
     I-57: no page header or counters; the columns run to the bottom.
     I-80: no stage strip either; each column's header names its stage and count. The sync state
     stays readable as data-status on each column, without a visible dot. -->
<div class="intents">
	{#if board.error}
		<p class="error" role="alert">{board.error}</p>
	{/if}

	{#if waiting.length}
		<section class="decisions" aria-label="Waiting for a person">
			<h3 class="eyebrow">Waiting for a person</h3>
			<IntentRefs refs={waiting} onIntent={onOpen} />
		</section>
	{/if}

	<!-- I-70: Live folds into a narrow strip with its name and count set vertically. -->
	<KanbanBoard
		columns={COLUMNS}
		label={(s) => COLUMN_LABEL[s]}
		fill
		strip={liveOpen ? null : 'live'}
		status={board.status}
	>
		{#snippet column(s)}
			{#if s === 'live' && !liveOpen}
				<button
					type="button"
					class="strip"
					aria-expanded={false}
					title={`${COLUMN_HINT[s]} Click to show.`}
					onclick={() => setLive(true)}
				>
					<span class="icon"><Icon name={s} size={15} /></span>
					<span class="eyebrow">{COLUMN_LABEL[s]}</span>
					<span class="n">{inColumn(s).length}</span>
				</button>
			{:else}
				<header title={COLUMN_HINT[s]}>
					<span class="icon"><Icon name={s} size={15} /></span>
					<h3 class="eyebrow">{COLUMN_LABEL[s]}</h3>
					<span class="n">{inColumn(s).length}</span>
					{#if s === 'live'}
						<button
							type="button"
							class="fold"
							aria-expanded={true}
							aria-label="Collapse the Live column"
							title="Collapse"
							onclick={() => setLive(false)}
						>
							<Icon name="back" size={13} />
						</button>
					{/if}
				</header>
				<!-- I-77: the sign button spans the column, between its title and its cards. -->
				{#if s === 'proposal'}
					<div class="sign-row">
						<SignRelease bind:carried {onOpen} />
					</div>
				{/if}
				{#each inColumn(s).filter((i) => !carried.includes(i.id)) as i (i.id)}
					{@const c = board.claimOf(i.id, now)}
					<button
						type="button"
						class="card"
						aria-label={`Open I-${i.seq} ${i.title}`}
						onclick={() => onOpen(`I-${i.seq}`)}
					>
						<span class="eyebrow">I-{i.seq} · {ago(i.state_since, now)}</span>
						<span class="title">{i.title}</span>
						{#if i.state === 'merged' && i.next_at}
							<span class="claim" title="On next; it moves to Proposal once next's checks pass">
								being checked on next · {ago(i.next_at, now)}
							</span>
						{/if}
						{#if i.queued_at}
							<span class="claim" title="GitHub's merge queue is testing its PR on top of main">
								queued to merge · {ago(i.queued_at, now)}
							</span>
						{/if}
						{#if i.needs_decision}
							<span class="decision" title="Waits for a person's decision (intent.decide)">
								<Icon name="stop" size={12} /> Needs a decision: {i.needs_decision}
							</span>
						{/if}
						{#if i.pr_number && (i.state === 'defined' || i.state === 'working')}
							<span class="claim">
								{waitingReason(i.pr_number ? board.prs[i.pr_number] : undefined, i.needs_decision)}
							</span>
						{/if}
						{#if waits[i.id]}
							<span class="claim" title="Its work starts when these land (I-260)">
								waits for {waits[i.id]}
							</span>
						{/if}
						{#if i.delegate_to && !c}
							<span class="claim">
								delegated to {i.delegate_to === 'claude' ? 'Claude' : i.delegate_to}
							</span>
						{/if}
						{#if c}
							<span class="claim" title={`Lease until ${clock(c.expires_at)} UTC`}>
								{c.agent ?? c.actor} · {ago(c.claimed_at, now)}
							</span>
						{/if}
						{#if i.pr_number}
							<span class="meta">PR #{i.pr_number}</span>
						{/if}
						<!-- I-87: gates and todos reached, the same number as the detail circle. -->
						<ProgressBar class="bar" value={progress(counts.value?.[i.id] ?? NONE)} />
					</button>
				{/each}
			{/if}
		{/snippet}
	</KanbanBoard>
</div>

<style>
	.intents {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.decisions {
		border: 1px solid var(--red);
		border-radius: var(--radius-sm);
		padding: 0.6rem 0.9rem;
		margin-bottom: 0.8rem;
	}
	.decision {
		display: flex;
		gap: 0.3rem;
		align-items: baseline;
		font-size: var(--text-sm);
		color: var(--red);
	}
	.claim {
		font-size: var(--text-sm);
		color: var(--amber-ink);
	}
	.meta {
		margin-top: 0.2rem;
		font-size: var(--text-xs);
		color: var(--muted);
	}
	.sign-row {
		margin: 0 0.25rem 0.6rem;
	}
	/* I-70: the collapsed Live column: its name and count read top to bottom. */
	.strip {
		all: unset;
		box-sizing: border-box;
		cursor: pointer;
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.6rem 0;
		writing-mode: vertical-rl;
		color: var(--ink);
	}
	.strip:hover {
		background: var(--card-2);
	}
	.strip:focus-visible {
		outline: 2px solid var(--amber);
		outline-offset: -2px;
	}
	.strip .eyebrow {
		margin: 0;
		font-size: var(--text-xs);
	}
	.fold {
		all: unset;
		cursor: pointer;
		display: grid;
		place-items: center;
		color: var(--muted);
		transform: scaleX(-1);
	}
	.fold:hover {
		color: var(--ink);
	}
</style>
