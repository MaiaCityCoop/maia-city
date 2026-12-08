<script lang="ts">
	import { errorText } from './error-text';
	// The admin home: one card per area, in the style of the Maia City home page.
	import { onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import { op, STATE_LABEL, STATES } from './intents.svelte';
	import { COLUMNS, type Column } from './content';
	import { COLUMN_LABEL } from './stories-view';

	/** I-139: one card for every view the nav offers (gates/stories-name.test.ts holds to it). */
	type View =
		| 'intents'
		| 'resources'
		| 'gates'
		| 'brain'
		| 'stories'
		| 'members'
		| 'membership'
		| 'inbox'
		| 'automations';
	let { onGo }: { onGo: (view: View) => void } = $props();

	type Summary = {
		intents: Record<string, number>;
		/** I-75: by what they point at, as the Resources page groups them. */
		resources: Record<'file' | 'link' | 'intent', number>;
		trace: number;
		gates: number;
		/** I-139: stories by the column they sit in, and the posts that are live. */
		stories: { columns: Record<Column, number>; posted: number };
	};
	let s = $state<Summary | null>(null);
	let error = $state<string | null>(null);

	const sum = (o: Record<string, number> | undefined, keys?: string[]) =>
		Object.entries(o ?? {})
			.filter(([k]) => !keys || keys.includes(k))
			.reduce((n, [, v]) => n + v, 0);
	const inFlight = $derived(
		sum(s?.intents, ['idea', 'defined', 'working', 'merged', 'proposal', 'shipping'])
	);
	const resources = $derived(sum(s?.resources));
	const stories = $derived(sum(s?.stories.columns));

	onMount(async () => {
		try {
			s = await op<Summary>('dashboard.summary');
		} catch (e) {
			error = errorText(e);
		}
	});
</script>

<section class="hero">
	<p class="eyebrow">Maia City · Admin</p>
	<h2>Dashboard</h2>
</section>
{#if error}<p class="error" role="alert">{error}</p>{/if}

<div class="grid">
	<button class="card intents" onclick={() => onGo('intents')} aria-label="Open intents">
		<span class="eyebrow">Work</span>
		<span class="title">Intents</span>
		<span class="line">
			Every piece of work from the first idea to live, with its goal, gates and trace.
		</span>
		<span class="stages">
			{#each STATES as st (st)}
				<span class="stage" data-state={st}>
					<span class="n">{s?.intents[st] ?? 0}</span>
					<span class="lbl"><Icon name={st} size={12} /> {STATE_LABEL[st]}</span>
				</span>
			{/each}
		</span>
		<span class="foot">
			<span class="big">{inFlight}</span><span class="unit">in flight</span>
			<span class="small">{s?.trace ?? 0} trace records · {s?.gates ?? 0} gates</span>
			<span class="go"><Icon name="arrow" size={18} /></span>
		</span>
	</button>

	<button class="card resources" onclick={() => onGo('resources')} aria-label="Open resources">
		<span class="eyebrow">Library</span>
		<span class="title">Resources</span>
		<span class="line">
			Everything the work rests on: files we store and links elsewhere, read the same way.
		</span>
		<span class="kinds">
			<span><span class="n">{s?.resources.file ?? 0}</span> files stored</span>
			<span><span class="n">{s?.resources.link ?? 0}</span> links</span>
			<span><span class="n">{s?.resources.intent ?? 0}</span> intents</span>
		</span>
		<span class="foot">
			<span class="big">{resources}</span><span class="unit">resources</span>
			<span class="go"><Icon name="arrow" size={18} /></span>
		</span>
	</button>

	<button class="card gates" onclick={() => onGo('gates')} aria-label="Open skills">
		<span class="eyebrow">Law</span>
		<span class="title">Skills</span>
		<span class="line">
			What must be true before work counts as done, by Skill: tests, metrics and guidelines, judged
			on live.
		</span>
		<span class="foot">
			<span class="big">{s?.gates ?? 0}</span><span class="unit">gates</span>
			<span class="go"><Icon name="arrow" size={18} /></span>
		</span>
	</button>

	<button class="card gates" onclick={() => onGo('brain')} aria-label="Open brain">
		<span class="eyebrow">Memory</span>
		<span class="title">Brain</span>
		<span class="line">
			What every agent here remembers and believes, its journal and its notes to you. Agents write
			it; you read it.
		</span>
		<span class="foot"><span class="go"><Icon name="arrow" size={18} /></span></span>
	</button>

	<button class="card stories" onclick={() => onGo('stories')} aria-label="Open stories">
		<span class="eyebrow">Voice</span>
		<span class="title">Stories</span>
		<span class="line">
			What happened, told on each platform: agents draft the posts, you approve them, Zernio
			publishes.
		</span>
		<span class="stages">
			{#each COLUMNS as c (c)}
				<span class="stage" data-column={c}>
					<span class="n">{s?.stories.columns[c] ?? 0}</span>
					<span class="lbl">{COLUMN_LABEL[c]}</span>
				</span>
			{/each}
		</span>
		<span class="foot">
			<span class="big">{s?.stories.posted ?? 0}</span><span class="unit">posts live</span>
			<span class="small">{stories} stories</span>
			<span class="go"><Icon name="arrow" size={18} /></span>
		</span>
	</button>

	<button class="card members" onclick={() => onGo('members')} aria-label="Open members">
		<span class="eyebrow">People</span>
		<span class="title">Members</span>
		<span class="line">Who is in Maia City and with which role, and who waits to join.</span>
		<span class="foot"><span class="go"><Icon name="arrow" size={18} /></span></span>
	</button>

	<button class="card members" onclick={() => onGo('membership')} aria-label="Open citizenship">
		<span class="eyebrow">Yours</span>
		<span class="title">Citizenship</span>
		<span class="line">
			Your own membership: where it stands, your plan, and what you paid for.
		</span>
		<span class="foot"><span class="go"><Icon name="arrow" size={18} /></span></span>
	</button>

	<button class="card members" onclick={() => onGo('inbox')} aria-label="Open inbox">
		<span class="eyebrow">Mail</span>
		<span class="title">Inbox</span>
		<span class="line">Every mail Maia City sent or received here, and what became of it.</span>
		<span class="foot"><span class="go"><Icon name="arrow" size={18} /></span></span>
	</button>

	<button class="card members" onclick={() => onGo('automations')} aria-label="Open automations">
		<span class="eyebrow">Mail</span>
		<span class="title">Automations</span>
		<span class="line">
			Every mail flow: what starts it, when it sends, what it says, how it went.
		</span>
		<span class="foot"><span class="go"><Icon name="arrow" size={18} /></span></span>
	</button>
</div>

<style>
	.hero {
		margin: 0.2rem 0 0.9rem;
	}
	.hero .eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.1rem 0 0;
		font-size: clamp(1.8rem, 3vw, 2.4rem);
		line-height: 1;
	}
	.error {
		color: var(--red);
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
		gap: 1rem;
	}
	.card {
		all: unset;
		box-sizing: border-box;
		cursor: pointer;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-height: 20rem;
		padding: 1.6rem 1.8rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}
	.card:hover {
		transform: translateY(-2px);
	}
	.card:focus-visible {
		outline: 2px solid var(--amber);
		outline-offset: 3px;
	}
	.title {
		font-family: var(--serif);
		font-size: clamp(2.2rem, 4vw, 3.2rem);
		line-height: 1;
		color: var(--ink);
	}
	.line {
		max-width: 30rem;
		font-size: 1rem;
		line-height: 1.5;
		color: var(--text);
	}
	.stages {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 0.4rem;
		margin-top: 0.8rem;
	}
	.stage {
		display: grid;
		gap: 0.2rem;
		padding: 0.55rem 0.6rem;
		border-radius: var(--radius-sm);
		background: var(--card-2);
		border: 1px solid var(--line);
	}
	.stage .n {
		font-family: var(--serif);
		font-size: 1.5rem;
		line-height: 1;
		color: var(--ink);
	}
	.lbl {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.6rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.kinds {
		display: grid;
		gap: 0.3rem;
		margin-top: 0.8rem;
		font-size: 0.9rem;
	}
	.kinds .n {
		font-family: var(--serif);
		font-size: 1.3rem;
		margin-right: 0.3rem;
	}
	.foot {
		margin-top: auto;
		display: flex;
		align-items: baseline;
		gap: 0.45rem;
	}
	.big {
		font-family: var(--serif);
		font-size: 2.6rem;
		line-height: 1;
		color: var(--green);
	}
	.unit {
		color: var(--text);
	}
	.small {
		margin-left: 0.8rem;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.go {
		margin-left: auto;
		align-self: center;
		width: 2.8rem;
		height: 2.8rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--amber);
		color: var(--amber-ink);
	}
	.resources {
		background: var(--navy);
	}
	.card.gates,
	.card.stories,
	.card.members {
		grid-column: 1 / -1;
		min-height: 11rem;
	}
	.stories .stages {
		grid-template-columns: repeat(6, minmax(0, 1fr));
	}
	.resources .eyebrow,
	.resources .line,
	.resources .unit,
	.resources .kinds {
		color: rgb(244 238 226 / 80%);
	}
	.resources .title,
	.resources .big,
	.resources .kinds .n {
		color: var(--navy-ink);
	}
	@media (max-width: 900px) {
		.grid {
			grid-template-columns: 1fr;
		}
		.stages {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
		.stories .stages {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>
