<script lang="ts" module>
	/** A mail flow as mail.flows answers it (I-149): the mail a mail actor sends, with its numbers. */
	export type MailFlow = {
		name: string;
		trigger: string;
		conditions: string[];
		delay: number;
		template: string;
		stream: string;
		mail: { subject: string; text: string };
		numbers: {
			total: number;
			delivered: number;
			opened: number;
			bounced: number;
			failed: number;
			last_sent: string | null;
		};
	};
</script>

<script lang="ts">
	// I-317: the inspector of one node, in the shell's right aside (the drawer on a phone): its
	// declaration, its numbers, the picked route's steps through it, and what waits there and why.
	// A mail actor also shows the mail it sends, rendered with sample values (mail.flows).
	import AsideMeta, { type MetaRow } from '../shell/AsideMeta.svelte';
	import AsideSection from '../shell/AsideSection.svelte';
	import { TYPES } from './FlowNode.svelte';
	import type { FlowNode, Lane, Outbox } from './graph';
	import type { Lit, Route } from './route';

	let {
		node: n,
		lane,
		outbox,
		route,
		lit,
		mail,
		picked,
		onPick
	}: {
		node: FlowNode;
		lane: Lane | null;
		outbox: Outbox;
		route: Route | null;
		lit: Lit;
		mail: MailFlow | null;
		picked: string | null;
		onPick: (subject: string) => void;
	} = $props();

	const when = (at: string | null) => (at ? at.slice(0, 16).replace('T', ' ') : 'never');
	const ad = $derived(outbox.adapters.find((a) => a.adapter === n.name));
	const numbers = $derived(lane?.numbers.states.find((s) => s.state === n.name));
	const taken = (from: string, to: string) =>
		lane?.numbers.edges.find((e) => e.from === from && e.to === to)?.taken ?? 0;

	const rows = $derived.by((): MetaRow[] => {
		const base: MetaRow[] = [
			{ label: 'Type', value: TYPES[n.type].label },
			{ label: 'Of', value: n.type === 'actor' ? '' : (n.kind ?? '') }
		];
		if (n.type === 'actor' && lane)
			return [
				...base,
				{ label: 'What', value: lane.description },
				{ label: 'Starts in', value: lane.initial },
				{ label: 'States', value: lane.states.length },
				{ label: 'Transitions', value: lane.transitions.length },
				{ label: 'Accepts', value: lane.messages.join(', ') },
				{ label: 'Through', value: lane.effects.join(', ') || 'no adapter' }
			];
		if (n.type === 'state' && numbers)
			return [
				...base,
				{ label: 'In it now', value: numbers.instances },
				{ label: 'Handled', value: numbers.handled },
				{ label: 'Failed', value: numbers.failed },
				{ label: 'Waiting', value: numbers.waiting },
				{ label: 'Last step', value: when(numbers.last) }
			];
		if (n.type === 'trigger' || n.type === 'operation')
			return [...base, { label: 'What', value: n.sub }];
		if (n.type === 'adapter' && ad)
			return [
				...base,
				{ label: 'Sends', value: ad.writes.join(', ') },
				{ label: 'Budget', value: `${ad.perMinute} a minute, ${ad.perHour} an hour` },
				{ label: 'Waiting', value: ad.waiting }
			];
		if (n.type === 'outbox') return [...base, { label: 'Waiting', value: outbox.waiting }];
		return base;
	});

	/** The transitions in and out of a state, with how often each was taken. */
	const moves = $derived(
		n.type === 'state' && lane
			? lane.transitions.filter(([f, t]) => f === n.name || t === n.name)
			: []
	);
	/** The picked route's steps through this node. */
	const steps = $derived(
		(route?.steps ?? []).filter((s) => {
			if (!n.kind || !s.subject.startsWith(`${n.kind}:`)) return false;
			if (n.type === 'state') return s.from === n.name || s.to === n.name;
			if (n.type === 'trigger') return s.type === n.name;
			return n.type === 'actor';
		})
	);
	const why = $derived(lit.waits.get(n.id));
</script>

<AsideMeta heading={n.name} {rows} />

{#if why}
	<AsideSection heading="Waits here">
		<p class="why">{why}</p>
	</AsideSection>
{/if}

{#if moves.length}
	<AsideSection heading="Transitions">
		<ul>
			{#each moves as [from, to] (`${from}>${to}`)}
				<li>{from} &rarr; {to} · <strong>{taken(from, to)}</strong> taken</li>
			{/each}
		</ul>
	</AsideSection>
{/if}

{#if n.type === 'outbox'}
	<AsideSection heading="Per adapter">
		<ul>
			{#each outbox.adapters as a (a.adapter)}
				<li>
					<strong>{a.adapter}</strong>: {a.waiting} waiting · {a.perMinute}/min · {a.perHour}/h
				</li>
			{/each}
		</ul>
	</AsideSection>
{/if}

{#if steps.length}
	<AsideSection heading={`Route of ${route?.subject}`}>
		<ol>
			{#each steps as s, i (i)}
				<li class:bad={s.outcome !== 'ok'}>
					<strong>{s.type}</strong>, {s.from} &rarr; {s.to}{#if s.outcome !== 'ok'}&nbsp;· {s.outcome}{/if}
				</li>
			{/each}
		</ol>
	</AsideSection>
{/if}

{#if n.type === 'actor' && lane?.subjects.length}
	<AsideSection heading="Newest subjects: pick one to light its route">
		<div class="picks">
			{#each lane.subjects as s (s.subject)}
				<button aria-pressed={picked === s.subject} onclick={() => onPick(s.subject)}>
					{s.key.slice(0, 8)} · {s.state}
				</button>
			{/each}
		</div>
	</AsideSection>
{/if}

{#if mail}
	<AsideSection heading="The mail">
		<p class="meta">{mail.template} · {mail.stream} · {mail.trigger}</p>
		<p><strong>{mail.mail.subject}</strong></p>
		<pre>{mail.mail.text}</pre>
		<p class="meta">
			{mail.numbers.total} sent · {mail.numbers.delivered} delivered · {mail.numbers.opened} opened ·
			{mail.numbers.bounced} bounced · {mail.numbers.failed} failed · last {when(
				mail.numbers.last_sent
			)}
		</p>
	</AsideSection>
{/if}

<style>
	ul,
	ol {
		margin: 0;
		padding-left: 1.1rem;
		font-size: 0.85rem;
		overflow-wrap: anywhere;
	}
	.why {
		margin: 0;
		color: var(--amber-dark);
		font-size: 0.85rem;
	}
	.bad {
		color: var(--red);
	}
	.meta {
		color: var(--muted);
		font-size: 0.8rem;
	}
	pre {
		max-height: 14rem;
		overflow: auto;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-family: inherit;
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
		font-size: 0.78rem;
		font-family: var(--mono);
	}
	.picks button[aria-pressed='true'] {
		border-color: var(--amber);
		background: color-mix(in srgb, var(--amber) 14%, transparent);
	}
</style>
