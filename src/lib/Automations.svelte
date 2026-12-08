<script lang="ts">
	// I-149: every mail flow as it runs, for admins. Each flow is drawn as a line of nodes, trigger
	// -> conditions and wait -> mail; the mail node opens the mail rendered with sample values.
	// Read-only: flows change in code (api/mail/flows.ts), never here.
	import { errorText } from './error-text';
	import { op } from './intents.svelte';

	type Flow = {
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

	let flows = $state<Flow[] | null>(null);
	let open = $state<string | null>(null);
	let error = $state<string | null>(null);

	$effect(() => {
		op<{ flows: Flow[] }>('mail.flows').then(
			(r) => (flows = r.flows),
			(e) => (error = errorText(e))
		);
	});

	/** A delay in words: at once, or after so many minutes, hours or days. */
	function wait(s: number) {
		if (s <= 0) return 'At once';
		if (s < 3600) return `After ${Math.round(s / 60)} min`;
		if (s < 86400) return `After ${Math.round(s / 3600)} h`;
		return `After ${Math.round(s / 86400)} days`;
	}
	const NUMBERS = [
		['total', 'sent'],
		['delivered', 'delivered'],
		['opened', 'opened'],
		['bounced', 'bounced'],
		['failed', 'failed']
	] as const;
</script>

<section class="automations" aria-label="Automations">
	<p class="eyebrow">Automations</p>
	<h2>Every mail flow, as it runs</h2>
	<p class="meta">Flows are code (api/mail/flows.ts); this view only shows them.</p>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if flows === null && !error}<p>Loading…</p>{/if}
	{#each flows ?? [] as f (f.name)}
		<article class="flow" aria-label={`Flow ${f.name}`}>
			<h3>{f.name}</h3>
			<ol class="graph">
				<li class="node trigger">
					<span class="kind">Trigger</span>
					<span>{f.trigger}</span>
				</li>
				<li class="node condition">
					<span class="kind">If · {wait(f.delay)}</span>
					{#each f.conditions as c (c)}<span>{c}</span>{/each}
				</li>
				<li class="node mail">
					<button
						class="mail-node"
						aria-expanded={open === f.name}
						onclick={() => (open = open === f.name ? null : f.name)}
					>
						<span class="kind">Mail · {f.template} · {f.stream}</span>
						<span>{f.mail.subject}</span>
					</button>
				</li>
			</ol>
			{#if open === f.name}
				<div class="preview">
					<p class="meta">Subject: {f.mail.subject}</p>
					<pre>{f.mail.text}</pre>
					<p class="meta">Plain text only: no HTML part, no tracking.</p>
				</div>
			{/if}
			<p class="numbers">
				{#each NUMBERS as [key, label] (key)}
					<span><strong>{f.numbers[key]}</strong> {label}</span>
				{/each}
				<span>
					last {f.numbers.last_sent ? f.numbers.last_sent.slice(0, 16).replace('T', ' ') : 'never'}
				</span>
			</p>
		</article>
	{/each}
</section>

<style>
	.automations {
		max-width: 56rem;
		margin: 1.5rem auto 0.8rem;
		padding: 1.4rem 1.5rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	h2 {
		margin: 0.3rem 0 0.2rem;
		font-size: clamp(1.3rem, 3vw, 1.7rem);
	}
	h3 {
		margin: 0 0 0.5rem;
		font-size: 1rem;
	}
	.flow {
		padding: 0.9rem 0;
		border-top: 1px solid var(--line);
	}
	.graph {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 1.4rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.node {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.6rem 0.7rem;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		font-size: 0.85rem;
		overflow-wrap: anywhere;
	}
	/* The edge to the next node. */
	.node:not(:last-child)::after {
		content: '';
		position: absolute;
		top: 50%;
		right: -1.2rem;
		width: 1rem;
		border-top: 2px solid var(--muted);
	}
	.mail {
		border-color: var(--amber);
		padding: 0;
	}
	.mail-node {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		width: 100%;
		padding: 0.6rem 0.7rem;
		border: 0;
		background: none;
		text-align: left;
		overflow-wrap: anywhere;
	}
	.kind {
		color: var(--muted);
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.preview {
		margin-top: 0.6rem;
	}
	pre {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-family: inherit;
		margin: 0.3rem 0;
	}
	.numbers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.9rem;
		margin: 0.6rem 0 0;
		font-size: 0.85rem;
	}
	.meta {
		color: var(--muted);
		font-size: 0.8rem;
	}
	.error {
		color: var(--red);
	}
	/* On a phone the nodes stack, the edges run down. */
	@media (max-width: 760px) {
		.graph {
			grid-template-columns: 1fr;
		}
		.node:not(:last-child)::after {
			top: auto;
			bottom: -1.2rem;
			right: auto;
			left: 1.2rem;
			width: 0;
			height: 1rem;
			border-top: 0;
			border-left: 2px solid var(--muted);
		}
	}
</style>
