<script lang="ts">
	// I-102: one memory as the brain holds it: its words, what it changed, five readings, what it
	// is tied to, the beliefs resting on it and how its words changed. Read only.
	import { errorText } from './error-text';
	import Icon from './Icon.svelte';
	import { op, since } from './intents.svelte';
	import { by, readings, pct, type MemoryDetail } from './brain';

	let {
		id,
		onClose,
		onMemory
	}: { id: string; onClose: () => void; onMemory: (id: string) => void } = $props();

	let d = $state<MemoryDetail | null>(null);
	let error = $state<string | null>(null);
	$effect(() => {
		op<MemoryDetail>('brain.get', { id }).then(
			(r) => (d = r),
			(e) => (error = errorText(e))
		);
	});
</script>

<aside class="detail" aria-label="Memory">
	<button class="close" aria-label="Close" onclick={onClose}><Icon name="x" size={16} /></button>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if d}
		<p class="eyebrow">
			{d.lesson ? 'lesson' : d.kind} · {d.domain}{d.standing ? ' · standing' : ''}{d.state !==
			'active'
				? ` · ${d.state}`
				: ''}
		</p>
		<p class="words">{d.content}</p>
		{#if d.impact}<p class="impact"><span class="eyebrow">What it changed</span>{d.impact}</p>{/if}
		<p class="meta">
			Kept {since(d.created_at)} by {by(d)}{d.project ? ` in ${d.project}` : ''}
		</p>
		<dl class="readings">
			{#each readings(d, d.link_list.length) as [k, v] (k)}<div>
					<dt>{k}</dt>
					<dd>{v}</dd>
				</div>{/each}
		</dl>

		<h4>Tied to <span>{d.link_list.length}</span></h4>
		<ul>
			{#each d.link_list as l (l.id + l.relation + l.direction)}
				<li>
					<button class="link" onclick={() => onMemory(l.id)}>
						<span class="meta">
							{l.direction === 'out' ? 'to' : 'from'} · {l.relation.replace('_', ' ')} · {pct(
								l.weight
							)}
						</span>
						{l.words}
					</button>
				</li>
			{:else}<li class="meta">Nothing yet.</li>{/each}
		</ul>

		{#if d.beliefs.length}
			<h4>Beliefs resting on it</h4>
			<ul>
				{#each d.beliefs as x (x.id)}<li>
						{x.statement} <span class="meta">{pct(x.confidence)}</span>
					</li>{/each}
			</ul>
		{/if}

		{#if d.versions.length}
			<h4>Its words before</h4>
			<ul>
				{#each d.versions as v (v.at)}
					<li>
						<span class="meta">{since(v.at)}{v.author_agent ? ` · ${v.author_agent}` : ''}</span><br
						/>{v.words}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</aside>

<style>
	.detail {
		position: sticky;
		top: 1rem;
		max-height: calc(100dvh - 2rem);
		overflow: auto;
		padding: 1.4rem 1.5rem;
		border-radius: var(--radius);
		background: var(--card-2);
		box-shadow: var(--shadow);
	}
	.close {
		float: right;
		width: 2rem;
		height: 2rem;
		padding: 0;
		display: grid;
		place-items: center;
	}
	.eyebrow {
		margin: 0;
	}
	.words {
		margin: 0.5rem 0;
		font-size: 1.05rem;
		line-height: 1.5;
		color: var(--ink);
		white-space: pre-wrap;
	}
	.impact {
		display: grid;
		gap: 0.2rem;
	}
	.meta {
		font-size: 0.75rem;
		color: var(--muted);
	}
	.readings {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 0.3rem;
		margin: 1rem 0;
		font-family: 'IBM Plex Mono', ui-monospace, monospace;
	}
	.readings div {
		padding: 0.45rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
	}
	dt {
		font-size: 0.6rem;
		text-transform: uppercase;
		color: var(--muted);
	}
	dd {
		margin: 0;
		color: var(--ink);
	}
	h4 {
		margin: 1.2rem 0 0.4rem;
	}
	h4 span {
		color: var(--muted);
		font-weight: 400;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.5rem;
	}
	.link {
		all: unset;
		cursor: pointer;
		display: grid;
	}
	.link:hover {
		color: var(--navy);
	}
	.error {
		color: var(--red);
	}
</style>
