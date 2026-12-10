<script lang="ts">
	// I-127: one story and its posts: what each would say, where, its state and planned time, its
	// link once posted and its failure. The only thing a person does here is approve, one post or
	// all that wait, with buttons (G-5); agents draft and edit through MCP.
	import { errorText, op } from './data.svelte';
	import Markdown from './Markdown.svelte';
	import ProgressBar from './ProgressBar.svelte';
	import * as v from './stories-view';
	import AsideMeta from './shell/AsideMeta.svelte';
	import { useShell } from './shell/slots.svelte';

	let { id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void } =
		$props();

	let story = $state<v.StoryCard | null>(null);
	let error = $state<string | null>(null);
	let busy = $state(false);
	const waiting = $derived(story ? v.waiting(story.posts) : []);
	const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'No time set');

	const load = () =>
		op<v.StoryCard>('stories.story', { story: id }).then(
			(s) => ((story = s), (error = null)),
			(e) => (error = errorText(e))
		);
	$effect(() => {
		load();
	});

	// I-196: the story's title is the top bar; where it stands the right aside.
	useShell(() => ({
		title: story?.title ?? 'Story',
		back: { to: 'stories', onclick: onClose },
		right: story ? facts : undefined
	}));

	async function approve(what: { post: string } | { story: string }) {
		busy = true;
		try {
			await op<{ approved: number }>('stories.approve', what);
			await load();
			onChanged();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<article class="story">
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	{#if story}
		<div class="intro">
			<ProgressBar
				value={v.line(story)}
				label={`${story.progress.done} of ${story.progress.total} posts past ${v.COLUMN_LABEL[story.column]}`}
			/>
			{#if story.body}
				<Markdown text={story.body} />
			{/if}
		</div>

		{#if waiting.length > 1}
			<button type="button" class="all" disabled={busy} onclick={() => approve({ story: id })}>
				Approve all {waiting.length}
			</button>
		{/if}

		<ul class="posts">
			{#each story.posts as p (p.id)}
				<li class="post" data-state={p.state}>
					<p class="eyebrow">{p.platform} · {p.type} · {v.STATE_LABEL[p.state]}</p>
					<p class="preview">{v.preview(p)}</p>
					{#if p.content.parts && p.content.parts.length > 1}
						<ol class="parts">
							{#each p.content.parts.slice(1) as part, i (i)}
								<li>{part}</li>
							{/each}
						</ol>
					{/if}
					<p class="meta">{when(p.scheduled_at)}</p>
					{#if p.url}
						<a class="link" href={p.url} target="_blank" rel="noopener noreferrer">Open the post</a>
					{/if}
					{#if p.error}
						<p class="error">{p.error}</p>
					{/if}
					{#if p.state === 'review'}
						<button type="button" disabled={busy} onclick={() => approve({ post: p.id })}>
							Approve
						</button>
					{/if}
				</li>
			{:else}
				<li class="meta">No posts derived yet.</li>
			{/each}
		</ul>
	{:else if !error}
		<p>Loading…</p>
	{/if}
</article>

{#snippet facts()}
	{#if story}
		<AsideMeta
			heading="Story"
			rows={[
				{ label: 'Column', value: v.COLUMN_LABEL[story.column] },
				{ label: 'Posts', value: `${story.progress.done} of ${story.progress.total} past it` }
			]}
		/>
	{/if}
{/snippet}

<style>
	.story {
		max-width: 760px;
		margin: 0 auto;
	}
	.intro,
	.post {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 0.9rem 1rem;
		margin-bottom: 0.6rem;
	}
	.posts {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.post[data-state='dropped'] {
		opacity: 0.55;
	}
	.preview {
		margin: 0.2rem 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.parts {
		margin: 0.2rem 0;
		padding-left: 1.2rem;
		overflow-wrap: anywhere;
	}
	.meta {
		margin: 0.2rem 0;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.link {
		display: inline-block;
		margin: 0.2rem 0;
		font-size: 0.85rem;
	}
	.all {
		margin-bottom: 0.6rem;
	}
	.error {
		color: var(--red);
		overflow-wrap: anywhere;
	}
</style>
