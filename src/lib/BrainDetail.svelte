<script lang="ts">
	// I-145: one memory, open in the pane beside the list, as Mnemos opens it: its row's meta and
	// the steps through the list, the memory engraved as a specimen, its words, what it changed, its
	// life line, five readings and the signed line; then See it in the mind, what it is tied to, the
	// beliefs resting on it, the sessions it came back in, its words before, and how to read the
	// figure. A person reading it changes nothing (brain.get, I-108). Correcting goes through the
	// chat: no field here.
	import { errorText } from './error-text';
	import { op } from './intents.svelte';
	import BrainSpecimen from './BrainSpecimen.svelte';
	import * as b from './brain';

	let {
		id,
		onClose,
		onMemory,
		onStep,
		onMind
	}: {
		id: string;
		onClose: () => void;
		onMemory: (id: string) => void;
		onStep: (by: -1 | 1) => void;
		onMind: (id: string) => void;
	} = $props();

	let d = $state<b.MemoryDetail | null>(null);
	let error = $state<string | null>(null);
	$effect(() => {
		op<b.MemoryDetail>('brain.get', { id }).then(
			(r) => (d = r),
			(e) => (error = errorText(e))
		);
	});
	const links = $derived(
		(d?.link_list ?? []).map((l) => ({
			id: l.id,
			relation: l.relation,
			weight: l.weight,
			direction: l.direction,
			partner: { ...l, id: l.id }
		}))
	);
	const signed = $derived(
		d
			? [
					b.longDay(d.created_at),
					`signed ${b.by(d)}`,
					d.standing ? 'standing: how it works every session' : null,
					d.state === 'dormant' ? 'gone quiet' : null
				]
					.filter(Boolean)
					.join(' · ')
			: ''
	);
	const relation = (r: string) => r.replace(/_/g, ' ');
</script>

<div class="detail" aria-label="A memory">
	<div class="pane-h">
		<div class="meta">
			{#if d}{#each b.rowMeta({ ...d, asked: false }) as x, i (x)}<span class:k={i > 0}>
						{x}
					</span>{/each}{/if}
		</div>
		<div class="acts">
			<button
				class="icon"
				aria-label="Previous memory"
				title="Previous (up)"
				onclick={() => onStep(-1)}
			>
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
					<path
						d="M4 10l4-4 4 4"
						fill="none"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
			</button>
			<button class="icon" aria-label="Next memory" title="Next (down)" onclick={() => onStep(1)}>
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
					<path
						d="M4 6l4 4 4-4"
						fill="none"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
			</button>
			<button class="icon" aria-label="Close" title="Close (Esc)" onclick={onClose}>
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
					<path
						d="M4.5 4.5l7 7M11.5 4.5l-7 7"
						fill="none"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
			</button>
		</div>
	</div>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if d}
		<BrainSpecimen memory={d} {links} label={b.lifeLine(d)} />
		<div class="body">
			<p class="words">{d.content}</p>
			{#if d.impact}
				<div class="changed">
					<span>What it changed, in its words</span>
					<p>{d.impact}</p>
				</div>
			{/if}
			<div class="about">
				<span class="life">{b.lifeLine(d)}</span>
				<span class="readings">
					{#each b.readings(d, d.link_list.length) as [k, v] (k)}<span><i>{k}</i>{v}</span>{/each}
				</span>
				<span class="signed">{signed}</span>
			</div>
		</div>
		<div class="alsos">
			<button class="also-link" onclick={() => onMind(d!.id)}>
				<span>See it in the mind</span>
			</button>
			{#if d.link_list.length}
				<details class="also">
					<summary><span>Tied to</span><span class="n">{d.link_list.length}</span></summary>
					<ul class="rows">
						{#each d.link_list.slice(0, 24) as l (l.id + l.relation + l.direction)}
							<li>
								<button class="rowb" onclick={() => onMemory(l.id)}>
									<span class="meta">
										<span>{b.shortDay(l.formed_at)}</span><span class="k">
											{relation(l.relation)}
										</span><span>{b.n2(l.weight)}</span>
									</span>
									<span class="row-words">{l.words}</span>
								</button>
							</li>
						{/each}
					</ul>
					{#if d.link_list.length > 24}<p class="count">and {d.link_list.length - 24} more</p>{/if}
				</details>
			{/if}
			{#if d.beliefs.length}
				<details class="also">
					<summary>
						<span>Beliefs resting on it</span><span class="n">{d.beliefs.length}</span>
					</summary>
					<ul class="lines">
						{#each d.beliefs as x (x.id)}<li>
								<span class="a">{x.statement}</span><span class="m">
									held at {b.pct(x.confidence)}
								</span>
							</li>{/each}
					</ul>
				</details>
			{/if}
			{#if d.hours.length}
				<details class="also">
					<summary><span>In its hours</span><span class="n">{d.hours.length}</span></summary>
					<ul class="lines">
						{#each d.hours as h (h.session)}<li>
								Came to mind in a session, {b.longDay(h.at)}<span class="m">{h.session}</span>
							</li>{/each}
					</ul>
				</details>
			{/if}
			{#if d.versions.length}
				<details class="also">
					<summary><span>Its words before</span><span class="n">{d.versions.length}</span></summary>
					<ul class="lines">
						{#each d.versions as v (v.at)}<li>
								<span class="a">{v.words}</span><span class="m">
									{b.longDay(v.at)}{v.author_agent ? ` · ${v.author_agent}` : ''}
								</span>
							</li>{/each}
					</ul>
				</details>
			{/if}
			<details class="also key">
				<summary><span>How to read the figure</span></summary>
				<ul>
					<li>
						Its size is how strongly it's kept. Round, it's a lesson; a drop is an experience, its
						front toward what it became.
					</li>
					<li>
						A spine for each link, as long as the link is strong{d.link_list.length > 64
							? ` (its strongest 64 of ${d.link_list.length})`
							: ''}. Barred, it supports; barbed, it contradicts. The stalk joins an experience to
						its lesson.
					</li>
					<li>
						A ring for each doubling of the times it came back. The centre grows as it settles. The
						threads around it reach as far as it's easy to reach.
					</li>
					<li>Drawn dashed and hollow, it has gone quiet.</li>
					<li>Correct it or let it go by asking avenMAIA in the chat.</li>
				</ul>
			</details>
		</div>
	{/if}
</div>

<style>
	.detail {
		padding-bottom: 32px;
		font-size: 0.95rem;
	}
	.pane-h {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 44px;
		padding: 0 20px;
		background: var(--card);
	}
	.acts {
		flex: none;
		display: flex;
		gap: 4px;
	}
	.icon {
		all: unset;
		box-sizing: border-box;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: var(--radius-sm);
		color: var(--ink);
		background: var(--card-2);
		cursor: pointer;
		transition: background 0.16s;
	}
	.icon:hover {
		background: var(--line);
	}
	.icon:focus-visible,
	.rowb:focus-visible,
	.also-link:focus-visible,
	summary:focus-visible {
		outline: 1.5px solid var(--navy);
		outline-offset: 2px;
	}
	.body,
	.error {
		margin-inline: 20px;
	}
	.words {
		margin: 0;
		max-width: 66ch;
		font-size: 1rem;
		color: var(--ink);
		white-space: pre-wrap;
	}
	.changed {
		margin-top: 24px;
	}
	.changed span {
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--muted);
	}
	.changed p {
		margin: 4px 0 0;
		color: var(--text);
	}
	.about {
		display: grid;
		gap: 12px;
		margin-top: 24px;
	}
	.life {
		font-size: 0.8rem;
		color: var(--text);
	}
	.readings {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		max-width: 440px;
		font:
			400 0.85rem 'IBM Plex Mono',
			ui-monospace,
			Menlo,
			monospace;
		color: var(--ink);
	}
	.readings i {
		display: block;
		margin-bottom: 1px;
		font-family: var(--sans);
		font-size: 0.7rem;
		font-style: normal;
		color: var(--muted);
	}
	.signed {
		font-size: 0.75rem;
		color: var(--muted);
	}
	.alsos {
		display: grid;
		margin: 16px 12px 0;
	}
	.also summary,
	.also-link {
		all: unset;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 32px;
		padding: 6px 8px;
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text);
		font-size: 0.8rem;
		list-style: none;
		transition:
			background 0.16s,
			color 0.16s;
	}
	.also summary::-webkit-details-marker {
		display: none;
	}
	.also summary .n {
		margin-left: auto;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.also summary::after {
		content: '';
		flex: none;
		width: 5px;
		height: 5px;
		margin: 0 2px 0 8px;
		border-right: 1.5px solid var(--muted);
		border-bottom: 1.5px solid var(--muted);
		transform: rotate(-45deg);
		transition: transform 0.16s;
	}
	.also[open] summary::after {
		transform: rotate(45deg);
	}
	.also-link::after {
		content: '';
		width: 5px;
		height: 5px;
		margin-right: 2px;
		border-right: 1.5px solid var(--muted);
		border-top: 1.5px solid var(--muted);
		transform: rotate(45deg);
	}
	.also summary:hover,
	.also-link:hover {
		background: var(--card-2);
		color: var(--ink);
	}
	.rows,
	.lines,
	.key ul {
		list-style: none;
		margin: 4px 8px 12px;
		padding: 0;
		display: grid;
	}
	.rows {
		gap: 2px;
		margin-inline: 0;
	}
	.rowb {
		all: unset;
		box-sizing: border-box;
		display: grid;
		gap: 2px;
		width: 100%;
		padding: 9px 8px 10px;
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.rowb:hover {
		background: var(--card-2);
	}
	.row-words {
		color: var(--ink);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.lines {
		gap: 12px;
		color: var(--text);
	}
	.lines .a {
		display: block;
		color: var(--ink);
	}
	.lines .m {
		display: block;
		margin-top: 2px;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.key ul {
		padding-left: 1.1em;
		list-style: disc;
		gap: 4px;
		max-width: 60ch;
		color: var(--muted);
		font-size: 0.8rem;
	}
	.count {
		margin: 0 8px 12px;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.error {
		color: var(--red);
	}
</style>
