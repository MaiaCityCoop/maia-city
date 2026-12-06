<script lang="ts">
	// One trace record, the same shape for every kind: a row that opens to its summary and resources.
	import Icon, { type IconName } from './Icon.svelte';
	import Markdown from './Markdown.svelte';
	import ResourceChip from './ResourceChip.svelte';
	import { since, type Trace } from './intents.svelte';

	let { item: t, now = Date.now() }: { item: Trace; now?: number } = $props();
	let open = $state(false);

	const ICON: Record<string, IconName> = {
		decided: 'proposal',
		tried: 'working',
		rejected: 'x',
		tested: 'testing',
		learned: 'idea',
		blocked: 'stop',
		measured: 'gauge',
		state: 'arrow',
		note: 'note'
	};
	const hasMore = $derived(!!t.summary || t.resources.length > 0);
	const when = $derived(
		new Date(t.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
	);
</script>

<li class="item" data-kind={t.kind} data-outcome={t.outcome}>
	<button class="row" aria-expanded={open} disabled={!hasMore} onclick={() => (open = !open)}>
		<span class="kind" title={t.kind}><Icon name={ICON[t.kind] ?? 'note'} size={13} /></span>
		<span class="text">
			<span class="title">{t.title}</span>
			{#if t.description}<span class="desc">{t.description}</span>{/if}
		</span>
		<span class="meta">
			{#if t.outcome !== 'ok'}<span class="outcome">{t.outcome}</span>{/if}
			{#if t.resources.length}<span class="res">
					<Icon name="link" size={11} />{t.resources.length}
				</span>{/if}
			<span class="ago" title={when}>{since(t.at, now)}</span>
			<span class="chev" class:open class:hidden={!hasMore}><Icon name="chevron" size={12} /></span>
		</span>
	</button>
	{#if open}
		<div class="body">
			{#if t.summary}<Markdown text={t.summary} />{/if}
			{#if t.resources.length}
				<div class="chips">
					{#each t.resources as r (r.id)}<ResourceChip resource={r} />{/each}
				</div>
			{/if}
			<p class="by">
				<span class="eyebrow">{t.kind}</span> · {when} · {t.actor}{#if t.session}
					· {t.session}{/if}
			</p>
		</div>
	{/if}
</li>

<style>
	.item {
		border-bottom: 1px solid var(--line);
	}
	.item:last-child {
		border-bottom: none;
	}
	.row {
		all: unset;
		box-sizing: border-box;
		width: 100%;
		display: grid;
		grid-template-columns: 1.6rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.6rem;
		padding: 0.45rem 0.2rem;
		cursor: pointer;
	}
	.row:disabled {
		cursor: default;
	}
	.row:focus-visible {
		outline: 2px solid var(--amber);
		border-radius: 8px;
	}
	.kind {
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--card-2);
		border: 1px solid var(--line);
		color: var(--ink);
	}
	[data-kind='decided'] .kind {
		background: var(--amber);
		border-color: var(--amber);
		color: var(--amber-ink);
	}
	[data-kind='rejected'] .kind,
	[data-kind='blocked'] .kind {
		color: var(--red);
	}
	[data-kind='tested'] .kind,
	[data-kind='learned'] .kind {
		color: var(--green);
	}
	[data-kind='state'] .kind {
		color: var(--muted);
	}
	.text {
		display: flex;
		align-items: baseline;
		gap: 0.55rem;
		min-width: 0;
	}
	.title {
		flex: none;
		max-width: 60%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink);
		font-weight: 500;
		font-size: 0.9rem;
	}
	.desc {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--muted);
		font-size: 0.84rem;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		font-size: 0.72rem;
		color: var(--muted);
	}
	.res {
		display: inline-flex;
		align-items: center;
		gap: 0.15rem;
	}
	.outcome {
		padding: 0 0.4rem;
		border-radius: 999px;
		border: 1px solid currentColor;
	}
	[data-outcome='fail'] .outcome {
		color: var(--red);
	}
	.chev {
		display: grid;
		transition: transform 0.15s ease;
	}
	.chev.open {
		transform: rotate(90deg);
	}
	.chev.hidden {
		visibility: hidden;
	}
	.body {
		margin: 0 0 0.6rem 2.2rem;
		padding: 0.6rem 0.8rem;
		background: var(--card-2);
		border-radius: var(--radius-sm);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-top: 0.5rem;
	}
	.by {
		margin: 0.5rem 0 0;
		font-size: 0.72rem;
		color: var(--muted);
	}
	.by .eyebrow {
		font-size: 0.62rem;
	}
	@media (max-width: 700px) {
		.text {
			flex-direction: column;
			gap: 0;
		}
		.title {
			max-width: 100%;
		}
	}
</style>
