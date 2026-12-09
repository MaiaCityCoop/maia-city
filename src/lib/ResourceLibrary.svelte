<script lang="ts">
	import { errorText } from './error-text';
	// Every resource, stored blob or link, as the same card. Read-only; filter by chips.
	import { onMount } from 'svelte';
	import Icon, { type IconName } from './Icon.svelte';
	import {
		op,
		resourceGroup,
		resourceSource,
		since,
		subtypeLabel,
		type LibraryResource,
		type ResourceGroup
	} from './intents.svelte';

	// I-88: a referenced intent or gate opens as itself (onRecord), not as a resource copy.
	let {
		onOpen,
		onRecord = () => {}
	}: { onOpen: (id: string) => void; onRecord?: (name: string) => void } = $props();

	let all = $state<LibraryResource[]>([]);
	let loaded = $state(false);
	let error = $state<string | null>(null);
	let group = $state<ResourceGroup | 'all'>('all');
	/** I-169: the source a link was read from (YouTube, Web), or every source. */
	let subtype = $state<string | null>(null);

	const GROUPS: { key: ResourceGroup | 'all'; label: string }[] = [
		{ key: 'all', label: 'All' },
		{ key: 'file', label: 'Files' },
		{ key: 'link', label: 'Links' },
		{ key: 'intent', label: 'Intents' }
	];
	const KIND_ICON: Record<string, IconName> = {
		commit: 'commit',
		pr: 'pr',
		branch: 'branch',
		file: 'file',
		path: 'path',
		intent: 'idea',
		article: 'link',
		paper: 'note',
		doc: 'note',
		video: 'arrow',
		image: 'file'
	};
	const count = (g: ResourceGroup | 'all') =>
		g === 'all' ? all.length : all.filter((r) => resourceGroup(r) === g).length;
	const subtypes = $derived([
		...new Set(all.map((r) => r.subtype).filter((s): s is string => !!s))
	]);
	const shown = $derived(
		all.filter(
			(r) => (group === 'all' || resourceGroup(r) === group) && (!subtype || r.subtype === subtype)
		)
	);

	onMount(async () => {
		try {
			all = await op<LibraryResource[]>('resource.library');
		} catch (e) {
			error = errorText(e);
		} finally {
			loaded = true;
		}
	});
</script>

<section class="hero">
	<p class="eyebrow">Maia City · Library</p>
	<h2>Resources</h2>
	<p class="sub">Files we store and links elsewhere, read the same way.</p>
</section>
{#if error}<p class="error" role="alert">{error}</p>{/if}

<div class="filters" role="group" aria-label="Filter resources">
	{#each GROUPS as g (g.key)}
		<button class="chip" class:on={group === g.key} onclick={() => (group = g.key)}>
			{g.label} <span>{count(g.key)}</span>
		</button>
	{/each}
	{#each subtypes as s (s)}
		<button
			class="chip"
			class:on={subtype === s}
			onclick={() => (subtype = subtype === s ? null : s)}
		>
			{subtypeLabel(s)} <span>{all.filter((r) => r.subtype === s).length}</span>
		</button>
	{/each}
</div>

<div class="grid">
	{#each shown as r (r.id)}
		<button
			class="card"
			data-group={resourceGroup(r)}
			onclick={() => (r.target_name ? onRecord(r.target_name) : onOpen(r.id))}
		>
			{#if r.thumbnail_url}
				<img class="tile thumb" src={r.thumbnail_url} alt="" loading="lazy" />
			{:else}
				<span class="tile">
					<Icon name={r.blob_hash ? 'file' : (KIND_ICON[r.kind] ?? 'link')} size={20} />
					<span class="type">{r.blob_type ?? r.kind}</span>
				</span>
			{/if}
			<span class="body">
				<span class="eyebrow">
					{r.kind}{#if r.subtype}
						· {subtypeLabel(r.subtype)}{/if} · {since(r.created_at)}
				</span>
				<span class="title">{r.title}</span>
				<span class="source">{resourceSource(r)}</span>
				{#if r.description || r.note}<span class="note">{r.description || r.note}</span>{/if}
				{#if r.status === 'partial'}<span class="partial">No transcript or text</span>{/if}
			</span>
			<span class="refs" title="referenced by">{r.refs}</span>
		</button>
	{:else}
		{#if loaded}<p class="empty">No resources yet.</p>{/if}
	{/each}
</div>

<style>
	.hero {
		margin: 0.2rem 0 0.8rem;
	}
	.hero .eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.1rem 0 0.3rem;
		font-size: clamp(1.8rem, 3vw, 2.4rem);
		line-height: 1;
	}
	.sub {
		margin: 0;
		color: var(--muted);
	}
	.error {
		color: var(--red);
	}
	.empty {
		color: var(--muted);
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-bottom: 0.9rem;
	}
	.chip {
		font-size: 0.8rem;
	}
	.chip span {
		color: var(--muted);
		margin-left: 0.2rem;
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.chip.on span {
		color: rgb(244 238 226 / 70%);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
		gap: 0.6rem;
	}
	.card {
		all: unset;
		box-sizing: border-box;
		cursor: pointer;
		display: grid;
		grid-template-columns: 3.4rem minmax(0, 1fr) auto;
		gap: 0.8rem;
		align-items: start;
		padding: 0.75rem;
		border-radius: var(--radius-sm);
		background: var(--card);
		box-shadow: var(--shadow);
		transition: transform 0.15s ease;
	}
	.card:hover {
		transform: translateY(-1px);
	}
	.card:focus-visible {
		outline: 2px solid var(--amber);
	}
	.tile {
		height: 3.4rem;
		border-radius: 10px;
		display: grid;
		place-items: center;
		align-content: center;
		gap: 0.15rem;
		background: var(--card-2);
		border: 1px solid var(--line);
		color: var(--ink);
	}
	.thumb {
		width: 3.4rem;
		object-fit: cover;
		padding: 0;
	}
	.partial {
		font-size: 0.66rem;
		color: var(--muted);
	}
	.card[data-group='file'] .tile {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--amber);
	}
	.type {
		max-width: 3rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.5rem;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		opacity: 0.8;
	}
	.body {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
	}
	.body .eyebrow {
		font-size: 0.6rem;
	}
	.title {
		color: var(--ink);
		font-weight: 500;
		font-size: 0.92rem;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}
	.source {
		font-size: 0.74rem;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.note {
		font-size: 0.76rem;
		color: var(--text);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.refs {
		min-width: 1.4rem;
		padding: 0.1rem 0.4rem;
		border-radius: 999px;
		background: var(--bg);
		font-size: 0.7rem;
		text-align: center;
		color: var(--muted);
	}
</style>
