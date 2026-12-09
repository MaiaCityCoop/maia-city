<script lang="ts">
	import BackButton from './BackButton.svelte';
	import { errorText } from './error-text';
	// Every gate, grouped by its Skill (I-69): the law of the system, read-only (I-17). Measured
	// gates lead with their numbers: the latest value large beside its limit, and its trend on
	// main (I-52).
	import { onMount } from 'svelte';
	import GateRow from './GateRow.svelte';
	import { allPages, since } from './intents.svelte';
	import { SKILLS } from './skills';

	// I-84: a grid of Skills first; opening one lists its gates and guidelines.
	let {
		onOpen,
		skill = null,
		onSkill = () => {}
	}: {
		onOpen: (name: string) => void;
		skill?: string | null;
		onSkill?: (skill: string | null) => void;
	} = $props();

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
		/** I-103: what the Skill is about, from the skill table. */
		skill_line: string | null;
	};

	let all = $state<LibraryGate[]>([]);
	let loaded = $state(false);
	let error = $state<string | null>(null);
	let filter = $state('all');
	const FILTERS = ['all', 'global', 'test', 'metric', 'review', 'proof', 'manual'];
	const matches = (g: LibraryGate, f: string) =>
		f === 'all' || (f === 'global' ? g.scope === 'global' : g.runner === f);
	/** Every gate by Skill, in the Skills' order; gates without one come last. */
	const groups = $derived(
		[
			...SKILLS.map((name) => {
				const gates = all.filter((g) => g.skill === name);
				return { skill: name as string, line: gates[0]?.skill_line ?? '', gates };
			}),
			{
				skill: 'No skill yet',
				line: 'Gates nobody has put in a Skill.',
				gates: all.filter((g) => !g.skill)
			}
		].filter((s) => s.gates.length)
	);
	const current = $derived(groups.find((s) => s.skill === skill) ?? null);
	const count = (f: string) => (current?.gates ?? []).filter((g) => matches(g, f)).length;
	const shown = $derived((current?.gates ?? []).filter((g) => matches(g, filter)));
	const isGuideline = (g: LibraryGate) => g.runner === 'review' || g.runner === 'manual';
	/** A Skill's state: fail if any of its gates fails, open if one is not measured yet, else pass. */
	const stateOf = (gates: LibraryGate[]) => {
		const states = gates.filter((g) => g.state === 'active').map(status);
		if (states.includes('fail')) return 'fail';
		return states.includes('not measured') ? 'open' : 'pass';
	};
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

	/** I-117: what a row says under its title once opened. */
	const meta = (g: LibraryGate) =>
		[
			g.runner,
			g.scope === 'global' ? 'global' : '',
			measured(g)
				? `${g.rule}${g.latest ? ` · ${g.latest.pr_number ? `PR #${g.latest.pr_number}` : 'main'} ${g.latest.commit_sha.slice(0, 7)} · ${since(g.latest.at)}` : ''}`
				: g.strength,
			g.required_by ? `${g.required_by} ${g.required_by === 1 ? 'intent' : 'intents'}` : ''
		]
			.filter(Boolean)
			.join(' · ');
	const measured = (g: LibraryGate) => g.runner === 'test' || g.runner === 'metric';

	onMount(async () => {
		try {
			all = await allPages<LibraryGate>('gate.library');
		} catch (e) {
			error = errorText(e);
		} finally {
			loaded = true;
		}
	});
</script>

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if !skill}
	<section class="hero">
		<p class="eyebrow">Maia City · Law</p>
		<h2>Skills</h2>
		<p class="sub">
			What must be true before work counts as done, by Skill: gates measured in CI and judged on
			live, and guidelines.
		</p>
	</section>
	<div class="grid">
		{#each groups as group (group.skill)}
			{@const guidelines = group.gates.filter(isGuideline).length}
			<button
				class="tile"
				data-state={stateOf(group.gates)}
				aria-label={`Open ${group.skill}`}
				onclick={() => onSkill(group.skill)}
			>
				<span class="dot"></span>
				<span class="tile-name">{group.skill}</span>
				<span class="tile-line">{group.line}</span>
				<span class="tile-count">
					{group.gates.length - guidelines}
					{group.gates.length - guidelines === 1 ? 'gate' : 'gates'} · {guidelines}
					{guidelines === 1 ? 'guideline' : 'guidelines'}
				</span>
			</button>
		{:else}
			{#if loaded}<p class="empty">No gates yet.</p>{/if}
		{/each}
	</div>
{:else}
	<BackButton to="skills" onclick={() => onSkill(null)} />
	<section class="hero">
		<p class="eyebrow">Skill</p>
		<h2>{skill}</h2>
		{#if current?.line}<p class="sub">{current.line}</p>{/if}
	</section>
	<div class="filters" role="group" aria-label="Filter gates">
		{#each FILTERS as f (f)}
			<button class="chip" class:on={filter === f} onclick={() => (filter = f)}>
				{f} <span>{count(f)}</span>
			</button>
		{/each}
	</div>
	<ul class="list">
		{#each shown as g (g.id)}
			<li>
				<GateRow
					name={g.name}
					title={g.title}
					description={g.description}
					status={status(g)}
					value={measured(g) && g.latest ? Number(g.latest.value) : null}
					limit={measured(g) && g.latest ? Number(g.latest.limit) : null}
					trend={measured(g) ? g.trend : []}
					meta={meta(g)}
					{onOpen}
				/>
			</li>
		{:else}
			{#if loaded}<li class="empty">No gates in {skill}.</li>{/if}
		{/each}
	</ul>
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: 0.8rem;
		margin-top: 0.8rem;
	}
	.tile {
		position: relative;
		display: grid;
		gap: 0.3rem;
		text-align: left;
		padding: 1rem 1.1rem 0.9rem;
		border-radius: var(--radius, 14px);
		border: 1px solid var(--line);
		background: var(--card);
		box-shadow: var(--shadow);
		cursor: pointer;
		font: inherit;
		color: var(--ink);
	}
	.tile:hover {
		border-color: var(--amber);
	}
	.tile .dot {
		position: absolute;
		top: 1rem;
		right: 1rem;
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 50%;
		background: var(--muted);
	}
	.tile[data-state='pass'] .dot {
		background: var(--green, #2e8b57);
	}
	.tile[data-state='fail'] .dot {
		background: var(--red, #c0392b);
	}
	.tile-name {
		font-weight: 700;
		font-size: 1.1rem;
	}
	.tile-line {
		color: var(--muted);
		font-size: 0.88rem;
	}
	.tile-count {
		margin-top: 0.3rem;
		font-size: 0.82rem;
		color: var(--muted);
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
</style>
