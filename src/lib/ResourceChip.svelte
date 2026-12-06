<script lang="ts">
	// One resource, the same everywhere: an icon for its kind, its title, and where it opens.
	import Icon, { type IconName } from './Icon.svelte';
	import { op, resourceHref, type Resource } from './intents.svelte';

	let { resource: r }: { resource: Resource } = $props();

	const ICON: Record<string, IconName> = {
		commit: 'commit',
		pr: 'pr',
		branch: 'branch',
		file: 'file',
		path: 'path',
		intent: 'idea'
	};
	const icon = $derived(ICON[r.kind] ?? (r.blob_hash ? 'file' : 'link'));
	const href = $derived(resourceHref(r));
	const label = $derived(
		r.locator && r.title !== r.locator && ['commit', 'pr', 'branch'].includes(r.kind)
			? `${r.title} · ${r.kind === 'commit' ? r.locator.slice(0, 7) : r.locator}`
			: r.title
	);

	async function openBlob() {
		const { url } = await op<{ url: string }>('blob.url', { hash: r.blob_hash });
		window.open(url, '_blank', 'noopener');
	}
</script>

{#if href}
	<a class="chip" {href} target="_blank" rel="noopener noreferrer" title={r.note || r.title}>
		<Icon name={icon} size={13} /><span>{label}</span>
	</a>
{:else if r.blob_hash}
	<button class="chip" onclick={openBlob} title={r.note || r.title} aria-label={`Open ${r.title}`}>
		<Icon name={icon} size={13} /><span>{label}</span>
	</button>
{:else}
	<span class="chip plain" title={r.note || r.title}>
		<Icon name={icon} size={13} /><span>{label}</span>
	</span>
{/if}

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		max-width: 100%;
		padding: 0.15rem 0.55rem;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--card-2);
		color: var(--ink);
		font: inherit;
		font-size: 0.74rem;
		text-decoration: none;
		cursor: pointer;
	}
	.chip span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	a.chip:hover,
	button.chip:hover {
		border-color: var(--ink);
	}
	.plain {
		cursor: default;
		color: var(--muted);
	}
</style>
