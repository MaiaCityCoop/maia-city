<script lang="ts">
	// I-127: the Stories view (named so in I-139), read only but for approving. Stories run through the columns of
	// their least advanced post (I-125); agents draft through MCP, a person approves on a story's
	// page. Loaded as its own chunk when opened.
	import { errorText, op } from './data.svelte';
	import { ago } from './format';
	import StoryPage from './StoryPage.svelte';
	import ProgressBar from './ProgressBar.svelte';
	import { COLUMNS } from '../../api/shared';
	import * as v from './stories-view';

	let { story, onStory }: { story: string | null; onStory: (id: string | null) => void } = $props();

	let stories = $state<v.StoryCard[]>([]);
	let error = $state<string | null>(null);
	let now = $state(Date.now());
	const cols = $derived(v.byColumn(stories));

	const load = () =>
		op<{ stories: v.StoryCard[] }>('stories.stories').then(
			(r) => ((stories = r.stories), (error = null)),
			(e) => (error = errorText(e))
		);
	/** Live refresh every 20 s while the tab is visible, like the Brain. */
	$effect(() => {
		load();
		const timer = setInterval(() => {
			if (document.hidden) return;
			now = Date.now();
			load();
		}, 20_000);
		return () => clearInterval(timer);
	});
</script>

{#if story}
	{#key story}
		<StoryPage id={story} onClose={() => onStory(null)} onChanged={load} />
	{/key}
{:else}
	<div class="content">
		{#if error}
			<p class="error" role="alert">{error}</p>
		{/if}
		<div class="board">
			{#each COLUMNS as c (c)}
				<section class="column" data-column={c} aria-label={v.COLUMN_LABEL[c]}>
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
				</section>
			{/each}
		</div>
	</div>
{/if}

<style>
	/* I-127: the story board, drawn like the intent board but its own: six columns, a line per card. */
	.error {
		color: var(--red);
	}
	.board {
		display: grid;
		gap: 0.45rem;
		grid-template-columns: repeat(6, minmax(150px, 1fr));
		overflow-x: auto;
		align-items: start;
		padding-bottom: 0.4rem;
	}
	.column {
		border-radius: var(--radius);
		background: var(--card);
		padding: 0 0.4rem 0.6rem;
		box-shadow: var(--shadow);
		min-height: 12rem;
	}
	.column header {
		color: var(--ink);
		display: flex;
		gap: 0.35rem;
		align-items: center;
		margin: 0 0.25rem 0.45rem;
		padding-top: 0.5rem;
	}
	.column h3 {
		flex: 1;
		margin: 0;
		font-size: 0.64rem;
	}
	.n {
		font-size: 1.05rem;
		font-family: var(--serif);
	}
	.card {
		all: unset;
		box-sizing: border-box;
		width: 100%;
		display: grid;
		gap: 0.1rem;
		cursor: pointer;
		padding: 0.35rem 0.5rem;
		margin-bottom: 0.25rem;
		border-radius: var(--radius-sm);
		background: var(--card-2);
		box-shadow: 0 1px 2px rgb(22 41 74 / 5%);
	}
	.card:hover {
		box-shadow: var(--shadow);
	}
	.card:focus-visible {
		outline-offset: 2px;
		outline: 2px solid var(--amber);
	}
	.card .eyebrow {
		font-size: 0.6rem;
		margin: 0;
	}
	.title {
		color: var(--ink);
		font-family: var(--serif);
		line-height: 1.2;
		font-size: 0.92rem;
		overflow-wrap: anywhere;
	}
	.failed {
		color: var(--red);
		font-size: 0.78rem;
	}
	.card :global(.bar) {
		margin-top: 0.25rem;
	}
	@media (max-width: 760px) {
		.board {
			grid-template-columns: repeat(6, 85vw);
			scroll-snap-type: x mandatory;
		}
		.column {
			scroll-snap-align: start;
		}
	}
</style>
