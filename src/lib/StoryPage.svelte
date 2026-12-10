<script lang="ts">
	// I-127: one story and its posts: what each would say, where, its state and planned time, its
	// link once posted and its failure. The only thing a person does here is approve, one post or
	// all that wait, with buttons (G-5); agents draft and edit through MCP.
	import { action, op, query } from './data.svelte';
	import { stamp } from './format';
	import Markdown from './Markdown.svelte';
	import ProgressBar from './ProgressBar.svelte';
	import * as v from './stories-view';
	import AsideMeta from './shell/AsideMeta.svelte';
	import { useShell } from './shell/slots.svelte';

	let { id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void } =
		$props();

	const q = query(() => op<v.StoryCard>('stories.story', { story: id }));
	const story = $derived(q.value ?? null);
	const waiting = $derived(story ? v.waiting(story.posts) : []);
	const when = (iso: string | null) => (iso ? stamp(iso) : 'No time set');

	// I-196: the story's title is the top bar; where it stands the right aside.
	useShell(() => ({
		title: story?.title ?? 'Story',
		back: { to: 'stories', onclick: onClose },
		right: story ? facts : undefined
	}));

	const approving = action(async (what: { post: string } | { story: string }) => {
		await op<{ approved: number }>('stories.approve', what);
		await q.reload();
		onChanged();
	});
	const approve = (what: { post: string } | { story: string }) => approving.run(what);
	const busy = $derived(approving.busy);
</script>

<article class="story">
	{#if q.error ?? approving.error}
		<p class="error" role="alert">
			{q.error ?? approving.error}
		</p>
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
						<p class="error failed">{p.error}</p>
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
	{:else if !q.error}
		<p class="empty" role="status">Loading…</p>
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
		font-size: var(--text-sm);
		color: var(--muted);
	}
	.link {
		display: inline-block;
		margin: 0.2rem 0;
		font-size: var(--text-md);
	}
	.all {
		margin-bottom: 0.6rem;
	}
	.failed {
		overflow-wrap: anywhere;
	}
</style>
