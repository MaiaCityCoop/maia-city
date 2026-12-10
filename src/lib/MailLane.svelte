<script lang="ts" module>
	/** A mail flow as mail.flows answers it (I-149). */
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
	// I-149, I-263: one mail flow drawn as a lane of the Flows view, trigger -> conditions and wait ->
	// mail; the mail node opens the mail rendered with sample values. Until mail runs on actors
	// (I-262), its lane comes from the mail registry (api/mail/flows.ts), not from actor.flows.
	let { flow: f }: { flow: MailFlow } = $props();
	let open = $state(false);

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

<article class="lane" aria-label={`Mail flow ${f.name}`}>
	<h3>{f.name} <span class="tag">mail</span></h3>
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
			<button class="mail-node" aria-expanded={open} onclick={() => (open = !open)}>
				<span class="kind">Mail · {f.template} · {f.stream}</span>
				<span>{f.mail.subject}</span>
			</button>
		</li>
	</ol>
	{#if open}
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

<style>
	.graph {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 1.4rem;
		margin: 0;
		padding: 0;
		list-style: none;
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
	.preview {
		margin-top: 0.6rem;
	}
	pre {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-family: inherit;
		margin: 0.3rem 0;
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
