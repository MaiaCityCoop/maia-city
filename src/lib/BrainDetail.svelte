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
