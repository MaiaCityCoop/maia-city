<script lang="ts">
	// I-148: every mail this environment sent or received, for admins only. Read-only: no compose,
	// no reply, no input fields; a mail's HTML is never rendered, only its text is shown.
	import { op, query } from './data.svelte';
	import { stamp } from './format';
	import AsideNav from './shell/AsideNav.svelte';
	import { useShell } from './shell/slots.svelte';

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

	let shown = $state<'all' | 'out' | 'in'>('all');
	let openId = $state<string | null>(null);
	const list = query(() =>
		op<{ mails: Mail[] }>('mail.list', { direction: shown === 'all' ? undefined : shown })
	);
	const mails = $derived(list.value?.mails ?? null);
	/** The opened mail, asked again whenever another one is opened. */
	const full = query(() => (openId ? op<Full>('mail.get', { id: openId }) : Promise.resolve(null)));
	const open = $derived(full.value && full.value.id === openId ? full.value : null);
	const error = $derived(list.error ?? (openId ? full.error : null));

	const show = (id: string) => (openId = openId === id ? null : id);

	// I-196: which mail is the left aside.
	useShell(() => ({ left: filters }));

	const when = stamp;
	const FILTERS = [
		['all', 'All'],
		['out', 'Sent'],
		['in', 'Received']
	] as const;
</script>

<section class="inbox" aria-label="Inbox">
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	{#if mails === null && !error}
		<p class="empty" role="status">Loading…</p>
	{:else if mails?.length === 0}
		<p class="meta">No mail yet.</p>
	{:else if mails}
		<ul>
			{#each mails as m (m.id)}
				<li>
					<button
						type="button"
						class="row"
						aria-expanded={openId === m.id}
						onclick={() => show(m.id)}
					>
						<span class="dir">{m.direction === 'out' ? 'To' : 'From'}</span>
						<span class="who">{m.direction === 'out' ? m.to : m.from}</span>
						<span class="subject">{m.subject || '(no subject)'}</span>
						<span class="meta">{m.flow ?? ''} {m.status} · {when(m.created_at)}</span>
					</button>
					{#if open?.id === m.id}
						<div class="mail">
							<p class="meta">From {open.from} to {open.to}</p>
							<pre>{open.text}</pre>
							{#if open.html}
								<p class="meta">An HTML part is kept; only the text is shown.</p>
							{/if}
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

{#snippet filters()}
	<AsideNav
		heading="Mail"
		items={FILTERS.map(([key, label]) => ({
			key,
			label,
			on: shown === key,
			pick: () => ((shown = key), (openId = null))
		}))}
	/>
{/snippet}

<style>
	.inbox {
		max-width: 48rem;
		margin: 1.5rem auto 0.8rem;
		padding: 1.4rem 1.5rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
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
		font-size: var(--text-sm);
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
		font-size: var(--text-sm);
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
</style>
