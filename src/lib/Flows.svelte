<script lang="ts">
	// I-263: every flow, for admins, drawn from what runs: one lane per actor kind from its declaration
	// and the one trace (actor.flows), the mail flows beside them until mail runs on actors (I-262).
	// Pick a subject from a lane and its route lights up (actor.route): its steps across actors and
	// what still waits, with why. Read-only: flows change in code, never here. On a phone the lanes
	// and their nodes stack.
	import { op, query } from './data.svelte';
	import { stamp } from './format';
	import FlowLane, { type Lane, type Lit } from './FlowLane.svelte';
	import MailLane, { type MailFlow } from './MailLane.svelte';

	type Step = {
		subject: string;
		type: string;
		from: string;
		to: string;
		outcome: string;
		error: string | null;
		attempt: number;
		at: string;
	};
	type Waiting = {
		subject: string;
		type: string;
		why: 'timer' | 'retry' | 'due';
		attempts: number;
		error: string | null;
		deliver_at: string;
		retry_at: string | null;
	};
	type Route = { subject: string; state: string; steps: Step[]; waiting: Waiting[] };

	const all = query(async () => {
		const [a, m] = await Promise.all([
			op<{ flows: Lane[] }>('actor.flows'),
			op<{ flows: MailFlow[] }>('mail.flows')
		]);
		return { lanes: a.flows, mail: m.flows };
	});
	const lanes = $derived(all.value?.lanes ?? null);
	const mail = $derived(all.value?.mail ?? null);
	const error = $derived(all.error);
	let picked = $state<string | null>(null);
	/** The picked subject's route; asked again whenever another subject is picked. */
	const routed = query(() =>
		picked ? op<Route>('actor.route', { subject: picked }) : Promise.resolve(null)
	);
	const route = $derived(routed.value && routed.value.subject === picked ? routed.value : null);
	const routeError = $derived(picked ? routed.error : null);

	const pick = (subject: string) => (picked = picked === subject ? null : subject);

	/** The states and edges a route went through in one lane, and where its subject stands. */
	function litIn(kind: string): Lit | null {
		if (!route) return null;
		const steps = route.steps.filter((s) => s.subject.startsWith(`${kind}:`));
		const here = route.subject.startsWith(`${kind}:`) ? route.state : null;
		if (!steps.length && !here) return null;
		return {
			states: new Set([...steps.flatMap((s) => [s.from, s.to]), ...(here ? [here] : [])]),
			edges: new Set(steps.filter((s) => s.from !== s.to).map((s) => `${s.from}>${s.to}`)),
			at: here
		};
	}

	const when = stamp;
	const WHY = {
		timer: 'a timer, due',
		retry: 'a retry after an error, at',
		due: 'due now, for the next pass, since'
	} as const;
</script>

<section class="flows" aria-label="Flows" aria-busy={lanes === null && !error}>
	<p class="meta">
		Every flow as it runs, drawn from its code and its recorded steps; this view only shows them.
	</p>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if lanes === null && !error}<p class="empty" role="status">Loading…</p>{/if}

	{#if picked}
		<div
			class="route"
			role="region"
			aria-label={`Route of ${picked}`}
			aria-busy={!route && !routeError}
		>
			<h3>Route of {picked}</h3>
			{#if routeError}<p class="error" role="alert">{routeError}</p>{/if}
			{#if route}
				<p class="meta">Now in <strong>{route.state}</strong></p>
				<ol class="steps">
					{#each route.steps as s, i (i)}
						<li class:bad={s.outcome !== 'ok'}>
							<span class="meta">{when(s.at)}</span>
							{s.subject}: <strong>{s.type}</strong>, {s.from} &rarr; {s.to}
							{#if s.outcome !== 'ok'}· {s.outcome} (attempt {s.attempt}){/if}
							{#if s.error}<span class="meta"> · {s.error}</span>{/if}
						</li>
					{:else}
						<li class="meta">No step recorded yet.</li>
					{/each}
				</ol>
				{#if route.waiting.length}
					<h4>Waits</h4>
					<ul class="steps">
						{#each route.waiting as w, i (i)}
							<li>
								{w.subject}: <strong>{w.type}</strong> waits for {WHY[w.why]}
								{when(w.why === 'retry' && w.retry_at ? w.retry_at : w.deliver_at)}
								{#if w.error}<span class="meta"> · {w.error}</span>{/if}
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</div>
	{/if}

	{#each lanes ?? [] as lane (lane.kind)}
		<FlowLane {lane} lit={litIn(lane.kind)} {picked} onPick={pick} />
	{/each}
	{#if lanes && !lanes.length}
		<p class="meta">No actor flow is declared yet.</p>
	{/if}
	{#each mail ?? [] as f (f.name)}
		<MailLane flow={f} />
	{/each}
</section>

<style>
	.flows {
		max-width: 56rem;
		margin: 1.5rem auto 0.8rem;
		padding: 1.4rem 1.5rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	/* What every lane shares: the lane, its title, its nodes and their labels. */
	.flows :global(.lane) {
		padding: 0.9rem 0;
		border-top: 1px solid var(--line);
	}
	.flows :global(h3) {
		margin: 0 0 0.5rem;
		font-size: var(--text-md);
		overflow-wrap: anywhere;
	}
	.flows :global(.node) {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.6rem 0.7rem;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		font-size: var(--text-md);
		overflow-wrap: anywhere;
	}
	.flows :global(.kind) {
		color: var(--muted);
		font-size: var(--text-xs);
		text-transform: uppercase;
	}
	.flows :global(.tag) {
		color: var(--muted);
		font-size: var(--text-xs);
		font-weight: normal;
	}
	.flows :global(.numbers) {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.9rem;
		margin: 0.6rem 0 0;
		font-size: var(--text-md);
	}
	.flows :global(.meta) {
		color: var(--muted);
		font-size: var(--text-sm);
	}
	.bad {
		color: var(--red);
	}
	.route {
		margin: 0.6rem 0 1rem;
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--amber);
		border-radius: var(--radius);
	}
	h4 {
		margin: 0.6rem 0 0.2rem;
		font-size: var(--text-md);
	}
	.steps {
		margin: 0.3rem 0 0;
		padding-left: 1.2rem;
		font-size: var(--text-md);
		overflow-wrap: anywhere;
	}
</style>
