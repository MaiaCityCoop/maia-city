<script lang="ts">
	// I-127: the Stories view (named so in I-139), read only but for approving. Stories run through the columns of
	// their least advanced post (I-125); agents draft through MCP, a person approves on a story's
	// page. Loaded as its own chunk when opened. I-327: the board is a <KanbanBoard>, read through
	// query() every 20 s while the tab is visible, like the Brain.
	import { op, query } from './data.svelte';
	import { ago } from './format';
	import KanbanBoard from './KanbanBoard.svelte';
	import StoryPage from './StoryPage.svelte';
	import ProgressBar from './ProgressBar.svelte';
	import { COLUMNS } from '../../api/shared';
	import * as v from './stories-view';

	let { story, onStory }: { story: string | null; onStory: (id: string | null) => void } = $props();

	const stories = query(() => op<{ stories: v.StoryCard[] }>('stories.stories'), {
		every: 20_000
	});
	const cols = $derived(v.byColumn(stories.value?.stories ?? []));
	/** The clock the cards' ages read: the time of the last answer. */
	const now = $derived.by(() => (void stories.value, Date.now()));
</script>

{#if story}
	{#key story}
		<StoryPage id={story} onClose={() => onStory(null)} onChanged={stories.reload} />
	{/key}
{:else}
	<div class="content">
		{#if stories.error}
			<p class="error" role="alert">{stories.error}</p>
		{/if}
		<KanbanBoard columns={COLUMNS} label={(c) => v.COLUMN_LABEL[c]}>
			{#snippet column(c)}
				<header title={v.COLUMN_HINT[c]}>
					<h3 class="eyebrow">{v.COLUMN_LABEL[c]}</h3>
					<span class="n">{cols[c].length}</span>
				</header>
				{#each cols[c] as s (s.id)}
					<button
						type="button"
						class="card"
						aria-label={`Open the story ${s.title}`}
						onclick={() => onStory(s.id)}
					>
						<span class="eyebrow">{v.postCount(s)} · {ago(s.updated_at, now)}</span>
						<span class="title">{s.title}</span>
						{#if s.failed}
							<span class="failed">{v.failures(s)}</span>
						{/if}
						<ProgressBar
							class="bar"
							value={v.line(s)}
							label={`${s.progress.done} of ${s.progress.total} posts past ${v.COLUMN_LABEL[c]}`}
						/>
					</button>
				{/each}
			{/snippet}
		</KanbanBoard>
	</div>
{/if}

<style>
	.failed {
		color: var(--red);
		font-size: var(--text-sm);
	}
</style>
