<script lang="ts">
	// I-169: what resource.ingest wrote for a link: its description and summary, and the original
	// it was read from (a transcript or the page's text), loaded from its blob.
	import { onMount } from 'svelte';
	import Markdown from './Markdown.svelte';
	import { op, type LibraryResource } from './intents.svelte';

	let { r }: { r: LibraryResource } = $props();

	let original = $state<string | null>(null);

	onMount(async () => {
		if (!r.source_hash) return;
		original = await op<{ text: string }>('blob.text', { hash: r.source_hash })
			.then((t) => t.text)
			.catch(() => null);
	});
</script>

{#if r.description || r.summary}
	<section class="card about">
		<h3 class="eyebrow">About</h3>
		{#if r.description}<Markdown text={r.description} />{/if}
		{#if r.summary}
			<h3 class="eyebrow">Summary</h3>
			<Markdown text={r.summary} />
		{/if}
	</section>
{/if}
{#if original != null}
	<section class="card">
		<details>
			<summary class="eyebrow">{r.kind === 'video' ? 'Transcript' : 'Original text'}</summary>
			<Markdown text={original} />
		</details>
	</section>
{:else if r.status === 'partial'}
	<section class="card">
		<p class="empty">
			{r.kind === 'video'
				? 'No transcript: the video has no captions we could read.'
				: 'The original text could not be read.'}
		</p>
	</section>
{/if}

<style>
	.card {
		padding: 1rem 1.2rem;
		margin-bottom: 0.8rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	.card h3 {
		margin: 0 0 0.6rem;
	}
	.about :global(p) {
		margin: 0 0 0.6rem;
	}
	summary {
		cursor: pointer;
	}
	.empty {
		color: var(--muted);
		margin: 0;
	}
</style>
