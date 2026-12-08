<script lang="ts">
	// I-148: every mail this environment sent or received, for admins only. Read-only: no compose,
	// no reply, no input fields; a mail's HTML is never rendered, only its text is shown.
	import { errorText } from './error-text';
	import { op } from './intents.svelte';

	type Mail = {
		id: string;
		direction: 'in' | 'out';
		from: string;
		to: string;
		subject: string;
		flow: string | null;
		status: string;
		created_at: string;
	};
	type Full = Mail & {
		text: string;
		html: string | null;
		attachments: { name: string; type: string; size: number }[];
		events: { type: string; at: string | null }[];
	};

	let mails = $state<Mail[] | null>(null);
	let shown = $state<'all' | 'out' | 'in'>('all');
	let open = $state<Full | null>(null);
	let error = $state<string | null>(null);

	$effect(() => {
		const direction = shown === 'all' ? undefined : shown;
		op<{ mails: Mail[] }>('mail.list', { direction }).then(
			(r) => (mails = r.mails),
			(e) => (error = errorText(e))
		);
	});

	async function show(id: string) {
		if (open?.id === id) return (open = null);
		try {
			open = await op<Full>('mail.get', { id });
		} catch (e) {
			error = errorText(e);
		}
	}

	const when = (t: string) => t.slice(0, 16).replace('T', ' ');
	const FILTERS = [
		['all', 'All'],
		['out', 'Sent'],
		['in', 'Received']
	] as const;
</script>

<section class="inbox" aria-label="Inbox">
	<p class="eyebrow">Inbox</p>
	<h2>Every mail, in and out</h2>
	<div class="filters">
		{#each FILTERS as [key, label] (key)}
			<button class:on={shown === key} onclick={() => ((shown = key), (open = null))}>
				{label}
			</button>
		{/each}
	</div>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if mails === null && !error}
		<p>Loading…</p>
	{:else if mails?.length === 0}
		<p class="meta">No mail yet.</p>
	{:else if mails}
		<ul>
			{#each mails as m (m.id)}
				<li>
					<button class="row" aria-expanded={open?.id === m.id} onclick={() => show(m.id)}>
						<span class="dir">{m.direction === 'out' ? 'To' : 'From'}</span>
						<span class="who">{m.direction === 'out' ? m.to : m.from}</span>
						<span class="subject">{m.subject || '(no subject)'}</span>
						<span class="meta">{m.flow ?? ''} {m.status} · {when(m.created_at)}</span>
					</button>
					{#if open?.id === m.id}
						<div class="mail">
							<p class="meta">From {open.from} to {open.to}</p>
							<pre>{open.text}</pre>
							{#if open.html}<p class="meta">An HTML part is kept; only the text is shown.</p>{/if}
							{#if open.attachments.length}
								<p class="meta">
									Attachments: {open.attachments.map((a) => `${a.name} (${a.type})`).join(', ')}
								</p>
							{/if}
							{#if open.events.length}
								<p class="meta">
									{open.events.map((e) => `${e.type}${e.at ? ` ${when(e.at)}` : ''}`).join(' · ')}
								</p>
							{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.inbox {
		max-width: 48rem;
		margin: 1.5rem auto 0.8rem;
		padding: 1.4rem 1.5rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	h2 {
		margin: 0.3rem 0 0.6rem;
		font-size: clamp(1.3rem, 3vw, 1.7rem);
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin-bottom: 0.6rem;
	}
	.filters .on {
		background: var(--amber);
		border-color: var(--amber);
		color: var(--ink);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		border-top: 1px solid var(--line);
	}
	.row {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.1rem 0.5rem;
		width: 100%;
		padding: 0.5rem 0;
		border: 0;
		background: none;
		text-align: left;
		overflow-wrap: anywhere;
	}
	.dir {
		color: var(--muted);
		font-size: 0.8rem;
	}
	.subject,
	.row .meta {
		grid-column: 1 / -1;
	}
	.subject {
		font-weight: 600;
	}
	.meta {
		color: var(--muted);
		font-size: 0.8rem;
		overflow-wrap: anywhere;
	}
	.mail {
		padding: 0 0 0.7rem;
	}
	pre {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-family: inherit;
		margin: 0.4rem 0;
	}
	.error {
		color: var(--red);
	}
</style>
