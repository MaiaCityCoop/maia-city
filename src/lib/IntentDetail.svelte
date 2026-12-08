<script lang="ts">
	import { errorText } from './error-text';
	// Read-only: everything here is written by agents through the MCP.
	import { onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import Markdown from './Markdown.svelte';
	import { seedKey } from './live/seed';
	import { SCHEMA, seedStore, userKey } from './session';
	import ResourceChip from './ResourceChip.svelte';
	import { countsOf, progress } from './progress';
	import { SKILLS } from './skills';
	import TraceItem from './TraceItem.svelte';
	import {
		op,
		REPO,
		since,
		STATE_HINT,
		STATE_LABEL,
		STATES,
		type IntentDetail
	} from './intents.svelte';

	let {
		name,
		onClose,
		onGate = () => {},
		onIntent = () => {}
	}: {
		name: string;
		onClose: () => void;
		onGate?: (name: string) => void;
		onIntent?: (name: string) => void;
	} = $props();

	let intent = $state<IntentDetail | null>(null);
	let error = $state<string | null>(null);
	let researchOpen = $state(false);
	let traceFilter = $state<string>('all');

	const KINDS = [
		'decided',
		'tried',
		'rejected',
		'tested',
		'learned',
		'blocked',
		'measured',
		'state',
		'note'
	];
	const kindsPresent = $derived(KINDS.filter((k) => intent?.trace.some((t) => t.kind === k)));
	const trace = $derived(
		intent?.trace.filter((t) => traceFilter === 'all' || t.kind === traceFilter) ?? []
	);
	/**
	 * I-69: the intent's gates and the global guidelines by Skill, as collapsible items with a count
	 * and a pass state. I-87: every Skill starts collapsed.
	 */
	const skillGroups = $derived(
		[...SKILLS, null].flatMap((skill) => {
			const gates = (intent?.gates ?? []).filter((g) => (g.skill ?? null) === skill);
			if (!gates.length) return [];
			const own = gates.filter((g) => g.required).length;
			const state = gates.some((g) => g.pass === false)
				? 'fail'
				: gates.every((g) => g.pass)
					? 'pass'
					: 'open';
			return [{ skill: skill ?? 'No skill yet', gates, own, state }];
		})
	);
	const todosDone = $derived(intent?.todos.filter((t) => t.done).length ?? 0);
	/** I-87: gates and todos together, the same number the board card draws as a bar. */
	const counts = $derived(intent ? countsOf(intent) : { gates: 0, green: 0, todos: 0, done: 0 });
	const reached = $derived(counts.green + counts.done);
	const total = $derived(counts.gates + counts.todos);
	const stage = $derived(intent ? STATES.indexOf(intent.state as (typeof STATES)[number]) : -1);
	/** Progress as a ring: circumference of r=42. */
	const C = 2 * Math.PI * 42;
	const ratio = $derived(intent ? progress(countsOf(intent)) : 0);

	onMount(async () => {
		// Paint the last version of this intent at once, then the fresh one (I-18).
		const key = seedKey(userKey(), `intent.get:${name}`, SCHEMA);
		const stored = await seedStore.load<IntentDetail>(key);
		if (stored?.[0] && !intent) intent = stored[0];
		try {
			intent = await op<IntentDetail>('intent.get', { intent: name });
			seedStore.save(key, [intent]).catch(() => {});
		} catch (e) {
			error = errorText(e);
		}
	});
</script>

<button class="back" onclick={onClose}><Icon name="back" size={16} /> Intents</button>
{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if intent}
	<section class="hero" data-state={intent.state}>
		<div class="lead">
			<p class="eyebrow">
				{intent.name} · {STATE_LABEL[intent.state]} for {since(
					intent.state_since
				)}{#if intent.pr_number}
					· PR #{intent.pr_number}{/if}
			</p>
			<h2>{intent.title}</h2>
			{#if intent.description}<p class="desc">{intent.description}</p>{/if}
			{#if intent.pr_number || intent.merge_sha || intent.branch}
				<p class="git">
					{#if intent.branch}<span>{intent.branch}</span>{/if}
					{#if intent.pr_number}<a
							href={`${REPO}/pull/${intent.pr_number}`}
							target="_blank"
							rel="noopener noreferrer"
						>
							PR #{intent.pr_number}
						</a>{/if}
					{#if intent.merge_sha}<a
							href={`${REPO}/commit/${intent.merge_sha}`}
							target="_blank"
							rel="noopener noreferrer"
						>
							merged as {intent.merge_sha.slice(0, 7)}
						</a>{/if}
				</p>
			{/if}
			<ol class="stepper" aria-label="Stage">
				{#each STATES as s, n (s)}
					<li class:done={n < stage} class:now={n === stage} title={STATE_HINT[s]}>
						<span class="dot"><Icon name={s} size={12} /></span>
						<span class="lbl">{STATE_LABEL[s]}</span>
					</li>
				{/each}
			</ol>
		</div>
		<figure class="ring" aria-label={`${reached} of ${total} gates and todos reached`}>
			<svg viewBox="0 0 100 100" width="96" height="96">
				<circle cx="50" cy="50" r="42" class="track" />
				<circle
					cx="50"
					cy="50"
					r="42"
					class="fill"
					stroke-dasharray={C}
					stroke-dashoffset={C * (1 - ratio)}
				/>
			</svg>
			<figcaption>
				<span class="big">{reached}/{total}</span><span>gates + todos</span>
			</figcaption>
		</figure>
	</section>

	<div class="grid">
		<div class="main">
			<section class="card">
				<h3 class="eyebrow">Goal</h3>
				{#if intent.goal}<Markdown text={intent.goal} />{:else}<p class="empty">
						No goal written yet.
					</p>{/if}
			</section>

			<section class="card">
				<div class="head">
					<h3 class="eyebrow">Research</h3>
					{#if intent.research}
						<button class="chip" onclick={() => (researchOpen = !researchOpen)}>
							{researchOpen ? 'Collapse' : 'Read all'}
						</button>
					{/if}
				</div>
				{#if intent.research}
					<div class:clamp={!researchOpen}><Markdown text={intent.research} /></div>
				{:else}<p class="empty">No research yet.</p>{/if}
			</section>

			<section class="card">
				<div class="head">
					<h3 class="eyebrow">Trace</h3>
					<span class="count">{intent.trace.length} records</span>
				</div>
				{#if kindsPresent.length > 1}
					<div class="filters" role="group" aria-label="Trace filter">
						{#each ['all', ...kindsPresent] as k (k)}
							<button class="chip" class:on={traceFilter === k} onclick={() => (traceFilter = k)}>
								{k}
							</button>
						{/each}
					</div>
				{/if}
				<ol class="trace">
					{#each trace as t (t.id)}
						<TraceItem item={t} />
					{:else}
						<li class="empty">Nothing recorded yet.</li>
					{/each}
				</ol>
			</section>
		</div>

		<aside>
			<section class="card">
				<div class="head">
					<h3 class="eyebrow">Todos</h3>
					<span class="numeral">{todosDone}<small>/{intent.todos.length}</small></span>
				</div>
				<ul class="todos">
					{#each intent.todos as t (t.id)}
						<li class:done={t.done}>
							<span class="box">
								{#if t.done}<Icon name="check" size={13} />{/if}
							</span>
							{t.title}
						</li>
					{:else}
						<li class="empty">No todos yet.</li>
					{/each}
				</ul>
			</section>

			<section class="card">
				<h3 class="eyebrow">Gates by Skill</h3>
				{#each skillGroups as group (group.skill)}
					<details class="skill">
						<summary>
							<span
								class="state"
								class:pass={group.state === 'pass'}
								class:fail={group.state === 'fail'}
							></span>
							<span class="skill-name">{group.skill}</span>
							<span class="count">{group.gates.length}</span>
							{#if group.own}<span class="own-count">{group.own} of this intent</span>{/if}
						</summary>
						<ul class="gates">
							{#each group.gates as g (g.id)}
								<li class:own={g.required}>
									<span
										class="state"
										class:pass={g.pass}
										class:fail={g.pass === false}
										class:guide={!g.required && g.pass == null}
									></span>
									<div>
										<button class="gate" onclick={() => onGate(g.name)}>{g.title}</button>
										<p class="sub">
											{g.name} · {g.runner} · {g.strength}{#if g.required}
												· <strong>this intent</strong>{:else if g.scope === 'global'}
												· global{/if}
										</p>
									</div>
								</li>
							{:else}
								<p class="empty">No gates referenced yet.</p>
							{/each}
						</ul>
					</details>
				{/each}
			</section>

			<section class="card">
				<h3 class="eyebrow">Resources</h3>
				<ul class="resources">
					{#each intent.resources as r (r.id)}
						<li>
							<ResourceChip resource={r} />
							{#if r.note}<p class="note">{r.note}</p>{/if}
						</li>
					{:else}
						<li class="empty">No resources yet.</li>
					{/each}
				</ul>
				<!-- I-88: the other side of a reference: intents that name this one. -->
				{#if intent.referenced_by?.length}
					<h4 class="eyebrow refby">Referenced by</h4>
					<ul class="resources">
						{#each intent.referenced_by as other (other.id)}
							<li>
								<button class="gate" onclick={() => onIntent(other.name)}>
									{other.name}
									{other.title}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</aside>
	</div>
{:else if !error}
	<p class="empty">Loading...</p>
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 1rem;
	}
	.error {
		color: var(--red);
	}
	.empty {
		color: var(--muted);
		margin: 0;
	}

	.hero {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 2rem;
		background: var(--navy);
		color: var(--navy-ink);
		border-radius: var(--radius);
		padding: 1.3rem 1.6rem;
		margin-bottom: 0.8rem;
		box-shadow: var(--shadow);
	}
	.hero .eyebrow {
		color: rgb(244 238 226 / 70%);
		margin: 0;
	}
	h2 {
		margin: 0.3rem 0;
		font-size: clamp(1.8rem, 3.2vw, 2.6rem);
		line-height: 1;
		color: var(--navy-ink);
	}
	.desc {
		margin: 0;
		font-size: 0.98rem;
		max-width: 46rem;
		color: rgb(244 238 226 / 88%);
	}
	.git {
		display: flex;
		flex-wrap: wrap;
		gap: 0.8rem;
		margin: 0.6rem 0 0;
		font-size: 0.8rem;
		color: rgb(244 238 226 / 70%);
	}
	.git a {
		color: var(--amber);
	}
	.stepper {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 0.9rem 0 0;
		padding: 0;
	}
	.stepper li {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.15rem 0.55rem 0.15rem 0.15rem;
		border-radius: 999px;
		border: 1px solid rgb(244 238 226 / 18%);
		color: rgb(244 238 226 / 55%);
		font-size: 0.7rem;
	}
	.stepper .dot {
		width: 1.25rem;
		height: 1.25rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: rgb(244 238 226 / 10%);
	}
	.stepper li.done {
		color: rgb(244 238 226 / 85%);
	}
	.stepper li.now {
		background: var(--amber);
		border-color: var(--amber);
		color: var(--amber-ink);
		font-weight: 600;
	}
	.stepper li.now .dot {
		background: rgb(22 41 74 / 12%);
	}
	.ring {
		position: relative;
		margin: 0;
		flex: none;
	}
	.ring svg {
		transform: rotate(-90deg);
	}
	.ring circle {
		fill: none;
		stroke-width: 7;
	}
	.track {
		stroke: rgb(244 238 226 / 14%);
	}
	.fill {
		stroke: var(--amber);
		stroke-linecap: round;
		transition: stroke-dashoffset 0.6s ease;
	}
	.ring figcaption {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		text-align: center;
		font-size: 0.6rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: rgb(244 238 226 / 70%);
	}
	.big {
		font-family: var(--serif);
		font-size: 1.5rem;
		letter-spacing: 0;
		text-transform: none;
		color: var(--navy-ink);
	}

	.grid {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		gap: 0.8rem;
	}
	.card {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 1rem 1.2rem;
		margin-bottom: 0.8rem;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.6rem;
	}
	.card h3 {
		margin: 0 0 0.6rem;
	}
	.head h3 {
		margin: 0;
	}
	.count {
		font-size: 0.8rem;
		color: var(--muted);
	}
	.numeral {
		font-family: var(--serif);
		font-size: 1.6rem;
		line-height: 1;
		color: var(--green);
	}
	.numeral small {
		font-size: 0.9rem;
		color: var(--muted);
	}
	.chip {
		font-size: 0.75rem;
		padding: 0.25rem 0.75rem;
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.clamp {
		max-height: 9rem;
		overflow: hidden;
		mask-image: linear-gradient(to bottom, #000 60%, transparent);
	}

	ul,
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin: 1rem 0 0.4rem;
	}
	.trace li {
		display: grid;
		grid-template-columns: 1.2rem 1fr;
		gap: 0.5rem;
		padding: 0.45rem 0;
		font-size: 0.9rem;
		border-bottom: 1px solid var(--line);
	}
	.trace li:last-child {
		border-bottom: none;
	}

	.todos li {
		display: flex;
		gap: 0.6rem;
		align-items: flex-start;
		padding: 0.25rem 0;
		font-size: 0.88rem;
		color: var(--ink);
	}
	.box {
		flex: none;
		width: 1.1rem;
		height: 1.1rem;
		margin-top: 0.1rem;
		border-radius: 50%;
		border: 1.5px solid var(--line);
		display: grid;
		place-items: center;
	}
	.todos li.done {
		color: var(--muted);
		text-decoration: line-through;
	}
	.todos li.done .box {
		background: var(--green);
		border-color: var(--green);
		color: #fff;
	}
	.skill summary {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		cursor: pointer;
		padding: 0.35rem 0;
	}
	.skill-name {
		font-weight: 600;
	}
	.skill .count {
		color: var(--muted);
	}
	.own-count {
		margin-left: auto;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.gates li.own .gate {
		font-weight: 600;
	}
	.refby {
		margin: 0.9rem 0 0.4rem;
	}
	.gates li {
		display: flex;
		gap: 0.6rem;
		padding: 0.3rem 0;
		font-size: 0.88rem;
	}
	.gates p,
	.resources p {
		margin: 0;
	}
	.state {
		flex: none;
		width: 0.8rem;
		height: 0.8rem;
		margin-top: 0.35rem;
		border-radius: 50%;
		border: 2px solid var(--muted);
		box-sizing: border-box;
	}
	.state.pass {
		background: var(--green);
		border-color: var(--green);
	}
	.state.fail {
		background: var(--red);
		border-color: var(--red);
	}
	.state.guide {
		border-style: dashed;
	}
	.gate {
		all: unset;
		cursor: pointer;
		color: var(--ink);
	}
	.gate:hover {
		text-decoration: underline;
	}
	.sub {
		font-size: 0.72rem;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.resources li {
		display: grid;
		gap: 0.2rem;
		padding: 0.3rem 0;
	}
	.resources li:last-child {
		border-bottom: none;
	}
	.resources .note {
		font-size: 0.82rem;
		color: var(--muted);
		margin-top: 0.2rem;
	}

	@media (max-width: 900px) {
		.hero {
			flex-direction: column;
			align-items: flex-start;
			padding: 1.8rem;
		}
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
