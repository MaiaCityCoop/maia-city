<script lang="ts">
	// I-263, I-317: every flow, for admins, drawn from what runs as one node canvas: triggers, the
	// actor framed with its states, its operation, the outbox and the adapters (src/lib/flow/graph.ts),
	// from the declarations and the one trace (actor.flows). Mail is an actor like every other. The
	// left aside chooses one flow or all and a subject, whose route lights up (actor.route); a tap on
	// a node opens it in the right aside, the drawer on a phone. Read-only: flows change in code.
	import { errorText } from './error-text';
	import Icon from './Icon.svelte';
	import Canvas from './flow/Canvas.svelte';
	import { TYPES } from './flow/FlowNode.svelte';
	import { graphOf, type FlowNode, type Lane, type Outbox } from './flow/graph';
	import { litOf, type Route } from './flow/route';
	import Inspector, { type MailFlow } from './flow/Inspector.svelte';
	import { op } from './intents.svelte';
	import AsideNav from './shell/AsideNav.svelte';
	import AsideSection from './shell/AsideSection.svelte';
	import { reveal, useShell } from './shell/slots.svelte';

	let lanes = $state<Lane[] | null>(null);
	let outbox = $state<Outbox>({ waiting: 0, adapters: [] });
	let mail = $state<MailFlow[]>([]);
	let error = $state<string | null>(null);
	/** The flow drawn: one kind, or all of them. */
	let flow = $state<string>('all');
	let picked = $state<string | null>(null);
	let route = $state<Route | null>(null);
	let routeError = $state<string | null>(null);
	let selected = $state<string | null>(null);

	$effect(() => {
		Promise.all([
			op<{ flows: Lane[]; outbox: Outbox }>('actor.flows', { limit: 100 }),
			op<{ flows: MailFlow[] }>('mail.flows')
		]).then(
			([a, m]) => {
				lanes = a.flows;
				outbox = a.outbox;
				mail = m.flows;
				flow = a.flows.some((l) => l.kind === 'intent') ? 'intent' : (a.flows[0]?.kind ?? 'all');
			},
			(e) => (error = errorText(e))
		);
	});

	const drawn = $derived((lanes ?? []).filter((l) => flow === 'all' || l.kind === flow));
	const graph = $derived(graphOf(drawn, outbox));
	const lit = $derived(litOf(graph, route));
	const node = $derived(graph.nodes.find((n) => n.id === selected) ?? null);
	const laneOf = (kind: string | null) => (lanes ?? []).find((l) => l.kind === kind) ?? null;
	const mailOf = (n: FlowNode) =>
		n.type === 'actor' && n.kind?.startsWith('mail.')
			? (mail.find((m) => `mail.${m.name}` === n.kind) ?? null)
			: null;

	function choose(kind: string) {
		flow = kind;
		selected = null;
	}
	function select(n: FlowNode) {
		selected = n.id;
		reveal('right');
	}
	function pick(subject: string) {
		if (picked === subject) {
			picked = null;
			route = null;
			return;
		}
		picked = subject;
		route = null;
		routeError = null;
		op<Route>('actor.route', { subject }).then(
			(r) => {
				if (picked === subject) route = r;
			},
			(e) => (routeError = errorText(e))
		);
	}

	useShell(() => ({ left: aside, right: node ? inspector : undefined }));
</script>

<section class="flows" aria-label="Flows" aria-busy={lanes === null && !error}>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if lanes === null && !error}<p role="status">Loading…</p>{/if}
	{#if lanes && !lanes.length}<p class="meta">No actor flow is declared yet.</p>{/if}
	{#if lanes?.length}
		<Canvas {graph} {lit} {selected} onSelect={select} />
	{/if}
</section>

{#snippet aside()}
	<AsideNav
		heading="Flows"
		items={[
			{
				key: 'all',
				label: 'All flows',
				count: lanes?.length,
				on: flow === 'all',
				pick: () => choose('all')
			},
			...(lanes ?? []).map((l) => ({
				key: l.kind,
				label: l.kind,
				count: l.states.length,
				on: flow === l.kind,
				pick: () => choose(l.kind)
			}))
		]}
	/>
	<AsideSection heading="Pick a subject to light its route">
		{#if routeError}<p class="error" role="alert">{routeError}</p>{/if}
		{#if picked && !route && !routeError}<p class="meta" role="status">Reading {picked}…</p>{/if}
		{#if route}
			<p class="meta">
				{route.subject.slice(0, 24)} is in <strong>{route.state}</strong>; {route.steps.length} steps,
				{route.waiting.length} waiting.
			</p>
		{/if}
		<div class="picks">
			{#each drawn as l (l.kind)}
				{#each l.subjects as s (s.subject)}
					<button aria-pressed={picked === s.subject} onclick={() => pick(s.subject)}>
						{flow === 'all' ? `${l.kind} ` : ''}{s.key.slice(0, 8)} · {s.state}
					</button>
				{/each}
			{:else}
				<p class="meta">No subject yet.</p>
			{/each}
		</div>
	</AsideSection>
	<AsideSection heading="Legend">
		<ul class="legend">
			{#each Object.entries(TYPES) as [type, t] (type)}
				<li data-type={type}>
					<span class="mark"><Icon name={t.icon} size={15} /></span>{t.label}
				</li>
			{/each}
		</ul>
		<p class="meta">
			Edges: messages in, transitions taken, effects waiting; dotted, an answer back.
		</p>
	</AsideSection>
{/snippet}

{#snippet inspector()}
	{#if node}
		<Inspector
			{node}
			lane={laneOf(node.kind)}
			{outbox}
			{route}
			{lit}
			mail={mailOf(node)}
			{picked}
			onPick={pick}
		/>
	{/if}
{/snippet}

<style>
	.flows {
		display: flex;
		flex-direction: column;
		height: calc(100dvh - 6.5rem - var(--bar-room));
		min-height: 24rem;
	}
	.error {
		color: var(--red);
	}
	.meta {
		color: var(--muted);
		font-size: 0.8rem;
	}
	.picks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.picks button {
		padding: 0.2rem 0.55rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text);
		font: inherit;
		font-family: var(--mono);
		font-size: 0.75rem;
		overflow-wrap: anywhere;
	}
	.picks button[aria-pressed='true'] {
		border-color: var(--amber);
		background: color-mix(in srgb, var(--amber) 14%, transparent);
	}
	.legend {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.3rem 0.6rem;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: 0.8rem;
	}
	.legend li {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}
	.legend .mark {
		display: flex;
		color: var(--navy);
	}
	.legend [data-type='trigger'] .mark {
		color: var(--coral);
	}
	.legend [data-type='operation'] .mark {
		color: var(--ember);
	}
	.legend [data-type='outbox'] .mark {
		color: var(--muted);
	}
	.legend [data-type='adapter'] .mark {
		color: var(--green);
	}
</style>
