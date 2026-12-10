<script lang="ts" module>
	/** One actor kind's lane as actor.flows answers it (I-263). */
	export type Lane = {
		kind: string;
		description: string;
		initial: string;
		states: string[];
		transitions: [string, string][];
		messages: string[];
		effects: string[];
		numbers: {
			states: {
				state: string;
				instances: number;
				handled: number;
				failed: number;
				waiting: number;
				last: string | null;
			}[];
			edges: { from: string; to: string; taken: number }[];
		};
		subjects: { subject: string; key: string; state: string; at: string }[];
	};
	/** The part of a picked subject's route that lies in one lane: its states and edges. */
	export type Lit = { states: Set<string>; edges: Set<string>; at: string | null };
</script>

<script lang="ts">
	// I-263: one actor kind drawn from its declaration: its messages (the triggers) in, its states as
	// nodes with their numbers from the one trace, its transitions as edges with how often each was
	// taken, its adapters out. A picked subject's route lights the states and edges it went through.
	import { stamp } from './format';
	let {
		lane,
		lit,
		picked,
		onPick
	}: { lane: Lane; lit: Lit | null; picked: string | null; onPick: (subject: string) => void } =
		$props();

	const numbers = $derived(new Map(lane.numbers.states.map((n) => [n.state, n])));
	const taken = (from: string, to: string) =>
		lane.numbers.edges.find((e) => e.from === from && e.to === to)?.taken ?? 0;
	const when = (at: string | null) => (at ? stamp(at) : 'never');
</script>

<article class="lane" aria-label={`Flow ${lane.kind}`}>
	<h3>{lane.kind} <span class="tag">actor</span></h3>
	<p class="meta">{lane.description}</p>
	<p class="ends">
		<span class="kind">Accepts</span>
		{#each lane.messages as m (m)}<span class="chip">{m}</span>{/each}
	</p>
	<ol class="states">
		{#each lane.states as s (s)}
			{@const n = numbers.get(s)}
			<li
				class="node state"
				class:initial={s === lane.initial}
				class:lit={lit?.states.has(s)}
				class:here={lit?.at === s}
			>
				<span class="kind">{s === lane.initial ? 'Starts in' : 'State'}</span>
				<strong>{s}</strong>
				<span class="numbers">
					<span><strong>{n?.instances ?? 0}</strong> in it</span>
					<span><strong>{n?.handled ?? 0}</strong> handled</span>
					<span class:bad={(n?.failed ?? 0) > 0}><strong>{n?.failed ?? 0}</strong> failed</span>
					<span><strong>{n?.waiting ?? 0}</strong> waiting</span>
					<span>last {when(n?.last ?? null)}</span>
				</span>
			</li>
		{/each}
	</ol>
	<ul class="edges" aria-label={`Transitions of ${lane.kind}`}>
		{#each lane.transitions as [from, to] (`${from}>${to}`)}
			<li class="edge" class:lit={lit?.edges.has(`${from}>${to}`)}>
				{from} &rarr; {to} · <strong>{taken(from, to)}</strong> taken
			</li>
		{/each}
	</ul>
	<p class="ends">
		<span class="kind">Through</span>
		{#each lane.effects as e (e)}<span class="chip">{e}</span>{:else}<span class="meta">
				no adapter
			</span>{/each}
	</p>
	{#if lane.subjects.length}
		<div class="subjects">
			<span class="kind">Newest subjects: pick one to see its route</span>
			<div class="picks">
				{#each lane.subjects as s (s.subject)}
					<button
						class="pick"
						aria-pressed={picked === s.subject}
						onclick={() => onPick(s.subject)}
					>
						{s.key} · {s.state}
					</button>
				{/each}
			</div>
		</div>
	{/if}
</article>

<style>
	.states {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.8rem;
		margin: 0.5rem 0;
		padding: 0;
		list-style: none;
	}
	.initial {
		border-style: dashed;
	}
	.lit {
		border-color: var(--amber);
		background: color-mix(in srgb, var(--amber) 12%, transparent);
	}
	.here {
		box-shadow: 0 0 0 2px var(--amber);
	}
	.numbers {
		font-size: var(--text-sm);
	}
	.bad {
		color: var(--red);
	}
	.edges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.8rem;
		margin: 0.4rem 0;
		padding: 0;
		list-style: none;
		font-size: var(--text-md);
	}
	.edge {
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
	}
	.ends {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem 0.5rem;
		margin: 0.4rem 0;
	}
	.chip {
		padding: 0.1rem 0.45rem;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--muted) 15%, transparent);
		font-family: var(--mono);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.subjects {
		margin-top: 0.5rem;
	}
	.picks {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-top: 0.3rem;
	}
	.pick {
		padding: 0.2rem 0.55rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: none;
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.pick[aria-pressed='true'] {
		border-color: var(--amber);
	}
</style>
