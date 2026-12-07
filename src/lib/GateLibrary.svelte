<script lang="ts">
	// Every gate, grouped by its Skill (I-69): the law of the system, read-only (I-17). Measured
	// gates lead with their numbers: the latest value large beside its limit, and its trend on
	// main (I-52).
	import { onMount } from 'svelte';
	import { chart, formatValue } from './gate-numbers';
	import { op, since } from './intents.svelte';
	import { SKILLS, SKILL_LINES } from './skills';

	let { onOpen }: { onOpen: (name: string) => void } = $props();

	type LibraryGate = {
		id: string;
		name: string;
		title: string;
		description: string;
		runner: string;
		rule: string;
		strength: string;
		scope: 'global' | 'referenced';
		state: 'draft' | 'active' | 'retired';
		baseline: number | null;
		def_hash: string | null;
		latest: {
			pass: boolean;
			value: number;
			limit: number;
			commit_sha: string;
			pr_number: number | null;
			at: string;
		} | null;
		/** Values of the last 20 verdicts on main, oldest first. */
		trend: number[];
		required_by: number;
		skill: string | null;
	};

	let all = $state<LibraryGate[]>([]);
	let loaded = $state(false);
	let error = $state<string | null>(null);
	let filter = $state('all');
	const FILTERS = ['all', 'global', 'test', 'metric', 'review', 'proof', 'manual'];
	const count = (f: string) =>
		all.filter((g) => f === 'all' || (f === 'global' ? g.scope === 'global' : g.runner === f))
			.length;
	const shown = $derived(
		all.filter(
			(g) => filter === 'all' || (filter === 'global' ? g.scope === 'global' : g.runner === filter)
		)
	);
	/** The shown gates by Skill, in the Skills' order; gates without one come last. */
	const groups = $derived(
		[
			...SKILLS.map((skill) => ({
				skill: skill as string,
				line: SKILL_LINES[skill],
				gates: shown.filter((g) => g.skill === skill)
			})),
			{ skill: 'No skill yet', line: '', gates: shown.filter((g) => !g.skill) }
		].filter((s) => s.gates.length)
	);
	const status = (g: LibraryGate) =>
		g.state !== 'active'
			? g.state
			: g.runner === 'review' || g.runner === 'manual'
				? 'guideline'
				: !g.latest
					? 'not measured'
					: g.latest.pass
						? 'pass'
						: 'fail';

	const SPARK = { w: 96, h: 24 };
	const spark = (g: LibraryGate) => chart(g.trend.map(Number), SPARK.w, SPARK.h);
	const measured = (g: LibraryGate) => g.runner === 'test' || g.runner === 'metric';

	onMount(async () => {
		try {
			all = await op<LibraryGate[]>('gate.library');
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loaded = true;
		}
	});
</script>

<section class="hero">
	<p class="eyebrow">Maia City · Law</p>
	<h2>Skills</h2>
	<p class="sub">
		What must be true before work counts as done, by Skill: gates measured in CI and judged on live,
		and guidelines.
	</p>
</section>
{#if error}<p class="error" role="alert">{error}</p>{/if}

<div class="filters" role="group" aria-label="Filter gates">
	{#each FILTERS as f (f)}
		<button class="chip" class:on={filter === f} onclick={() => (filter = f)}>
			{f} <span>{count(f)}</span>
		</button>
	{/each}
</div>

{#each groups as group (group.skill)}
	<section class="skill" aria-label={group.skill}>
		<h3>{group.skill} <span class="n">{group.gates.length}</span></h3>
		{#if group.line}<p class="line">{group.line}</p>{/if}
		<ul class="list">
			{#each group.gates as g (g.id)}
				<li>
					<button class="row" data-status={status(g)} onclick={() => onOpen(g.name)}>
						<span class="dot"></span>
						<span class="name">{g.name}</span>
						<span class="text">
							<span class="title">{g.title}</span>
							<span class="desc">{g.description}</span>
						</span>
						<span class="side">
							{#if measured(g) && g.latest}
								<span class="numbers">
									{#if spark(g)}
										<svg
											class="spark"
											viewBox={`-2 -2 ${SPARK.w + 4} ${SPARK.h + 4}`}
											aria-label={`Trend on main: ${g.trend.map(formatValue).join(', ')}`}
										>
											<polyline points={spark(g)?.points} />
										</svg>
									{/if}
									<span class="big">{formatValue(g.latest.value)}</span>
									<span class="limit">limit {formatValue(g.latest.limit)}</span>
								</span>
							{/if}
							<span class="badges">
								{#if g.scope === 'global'}<span class="badge">global</span>{/if}
								<span class="badge">{g.runner}</span>
								<span class="badge status">{status(g)}</span>
							</span>
							<span class="meta">
								{#if measured(g)}
									{g.rule}{#if g.latest}
										· {g.latest.pr_number ? `PR #${g.latest.pr_number}` : 'main'}
										{g.latest.commit_sha.slice(0, 7)} · {since(g.latest.at)}{/if}
								{:else}{g.strength}{/if}
								{#if g.required_by}
									· {g.required_by} {g.required_by === 1 ? 'intent' : 'intents'}{/if}
							</span>
						</span>
					</button>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	{#if loaded}<p class="empty">No gates yet.</p>{/if}
{/each}

<style>
	.skill {
		margin: 1.2rem 0 0;
	}
	.skill h3 {
		margin: 0;
		font-size: 1.05rem;
	}
	.skill h3 .n {
		opacity: 0.55;
		font-weight: 400;
	}
	.skill .line {
		margin: 0.15rem 0 0.4rem;
		opacity: 0.7;
		font-size: 0.9rem;
	}
	.hero {
		margin: 0.2rem 0 0.8rem;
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
		color: var(--muted);
	}
	.error {
		color: var(--red);
	}
	.empty {
		color: var(--muted);
		padding: 1rem;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-bottom: 0.9rem;
	}
	.chip {
		font-size: 0.8rem;
	}
	.chip span {
		color: var(--muted);
		margin-left: 0.2rem;
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.chip.on span {
		color: rgb(244 238 226 / 70%);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0.4rem 1rem;
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}
	.list li + li {
		border-top: 1px solid var(--line);
	}
	.row {
		all: unset;
		box-sizing: border-box;
		cursor: pointer;
		width: 100%;
		display: grid;
		grid-template-columns: 0.8rem 3rem minmax(0, 1fr) auto;
		gap: 0.7rem;
		align-items: start;
		padding: 0.65rem 0.2rem;
	}
	.row:focus-visible {
		outline: 2px solid var(--amber);
		border-radius: 8px;
	}
	.dot {
		width: 0.7rem;
		height: 0.7rem;
		margin-top: 0.35rem;
		border-radius: 50%;
		border: 2px solid var(--muted);
		box-sizing: border-box;
	}
	[data-status='pass'] .dot {
		background: var(--green);
		border-color: var(--green);
	}
	[data-status='fail'] .dot {
		background: var(--red);
		border-color: var(--red);
	}
	[data-status='guideline'] .dot {
		border-style: dashed;
	}
	.name {
		font-size: 0.78rem;
		letter-spacing: 0.08em;
		color: var(--muted);
		margin-top: 0.1rem;
	}
	.text {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
	}
	.title {
		color: var(--ink);
		font-weight: 500;
	}
	.desc {
		font-size: 0.84rem;
		color: var(--muted);
		line-height: 1.4;
	}
	.side {
		display: grid;
		justify-items: end;
		gap: 0.25rem;
	}
	.badges {
		display: flex;
		gap: 0.3rem;
	}
	.badge {
		font-size: 0.6rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		padding: 0.12rem 0.5rem;
		border-radius: 999px;
		border: 1px solid var(--line);
		background: var(--card-2);
		color: var(--muted);
		white-space: nowrap;
	}
	[data-status='pass'] .status {
		color: var(--green);
		border-color: currentColor;
	}
	[data-status='fail'] .status {
		color: var(--red);
		border-color: currentColor;
	}
	.numbers {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
	}
	.big {
		font-size: 1.7rem;
		font-weight: 600;
		line-height: 1;
		color: var(--ink);
		font-variant-numeric: tabular-nums;
	}
	[data-status='fail'] .big {
		color: var(--red);
	}
	.limit {
		font-size: 0.72rem;
		color: var(--muted);
		white-space: nowrap;
	}
	.spark {
		width: 6rem;
		height: 1.5rem;
		align-self: center;
	}
	.spark polyline {
		fill: none;
		stroke: var(--navy);
		stroke-width: 1.5;
	}
	.meta {
		font-size: 0.72rem;
		color: var(--muted);
		white-space: nowrap;
	}
	@media (max-width: 760px) {
		.row {
			grid-template-columns: 0.8rem minmax(0, 1fr);
		}
		.name {
			display: none;
		}
		.side {
			grid-column: 2;
			justify-items: start;
		}
	}
</style>
