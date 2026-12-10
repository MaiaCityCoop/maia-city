<script lang="ts">
	// I-169, I-174: what artifact.ingest wrote for a link: its description (three sentences at most)
	// and its summary (an overview, then the key points), and the original it was read from (a
	// transcript or the page's text), loaded from its blob.
	import { errorText, op } from './data.svelte';
	import { onMount } from 'svelte';
	import Markdown from './Markdown.svelte';
	import { type LibraryArtifact } from './intents.svelte';

	let { r }: { r: LibraryArtifact } = $props();

	let original = $state<string | null>(null);
	let loading = $state(false);
	let failed = $state<string | null>(null);

	onMount(async () => {
		if (!r.source_hash) return;
		loading = true;
		original = await op<{ text: string }>('blob.text', { hash: r.source_hash })
			.then((t) => t.text)
			.catch((e) => {
				failed = errorText(e);
				return null;
			});
		loading = false;
	});
</script>

{#if r.description || r.summary}
	<section class="card about">
		{#if r.description}
			<h3 class="eyebrow">Description</h3>
			<p class="lede">{r.description}</p>
		{/if}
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
{:else if loading}
	<section class="card" aria-busy="true">
		<p class="empty">Loading the original.</p>
	</section>
{:else if failed}
	<section class="card">
		<p class="empty" role="alert">The original could not be loaded: {failed}</p>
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
	.about :global(p) {
		margin: 0 0 0.6rem;
	}
	.lede {
		font-size: 1.05rem;
	}
	summary {
		cursor: pointer;
	}
	.empty {
		color: var(--muted);
		margin: 0;
	}
</style>
