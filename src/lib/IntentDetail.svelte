<script lang="ts">
	// Read-only: everything here is written by agents through the MCP.
	import { onMount } from 'svelte';
	import Icon from './Icon.svelte';
	import Markdown from './Markdown.svelte';
	import { op, since, STATE_HINT, STATE_LABEL, STATES, type IntentDetail } from './intents.svelte';

	let { name, onClose }: { name: string; onClose: () => void } = $props();

	let intent = $state<IntentDetail | null>(null);
	let error = $state<string | null>(null);
	let researchOpen = $state(false);
	let traceFilter = $state<string>('all');

	const KINDS = [
		'decided',
		'tried',
		'rejected',
		'tested',
		'learned',
		'blocked',
		'measured',
		'state',
		'note'
	];
	const decided = $derived(intent?.trace.filter((t) => t.kind === 'decided') ?? []);
	const kindsPresent = $derived(KINDS.filter((k) => intent?.trace.some((t) => t.kind === k)));
	const trace = $derived(
		intent?.trace.filter((t) => traceFilter === 'all' || t.kind === traceFilter) ?? []
	);
	const required = $derived(intent?.gates.filter((g) => g.required) ?? []);
	const global = $derived(intent?.gates.filter((g) => g.scope === 'global') ?? []);
	const passed = $derived(required.filter((g) => g.pass).length);
	const todosDone = $derived(intent?.todos.filter((t) => t.done).length ?? 0);
	const stage = $derived(intent ? STATES.indexOf(intent.state as (typeof STATES)[number]) : -1);
	/** Gate progress as a ring: circumference of r=42. */
	const C = 2 * Math.PI * 42;
	const ratio = $derived(required.length ? passed / required.length : 0);

	async function openBlob(hash: string) {
		const { url } = await op<{ url: string }>('blob.url', { hash });
		window.open(url, '_blank', 'noopener');
	}

	const time = (iso: string) =>
		new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

	onMount(async () => {
		try {
			intent = await op<IntentDetail>('intent.get', { intent: name });
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	});
</script>

<button class="back" onclick={onClose}><Icon name="back" size={16} /> Intents</button>
{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if intent}
	<section class="hero" data-state={intent.state}>
		<div class="lead">
			<p class="eyebrow">
				{intent.name} · {STATE_LABEL[intent.state]} for {since(
					intent.state_since
				)}{#if intent.pr_number}
					· PR #{intent.pr_number}{/if}
			</p>
			<h2>{intent.title}</h2>
			{#if intent.description}<p class="desc">{intent.description}</p>{/if}
			<ol class="stepper" aria-label="Stage">
				{#each STATES as s, n (s)}
					<li class:done={n < stage} class:now={n === stage} title={STATE_HINT[s]}>
						<span class="dot"><Icon name={s} size={12} /></span>
						<span class="lbl">{STATE_LABEL[s]}</span>
					</li>
				{/each}
			</ol>
		</div>
		<figure class="ring" aria-label={`${passed} of ${required.length} gates reached`}>
			<svg viewBox="0 0 100 100" width="96" height="96">
				<circle cx="50" cy="50" r="42" class="track" />
				<circle
					cx="50"
					cy="50"
					r="42"
					class="fill"
					stroke-dasharray={C}
					stroke-dashoffset={C * (1 - ratio)}
				/>
			</svg>
			<figcaption><span class="big">{passed}/{required.length}</span><span>gates</span></figcaption>
		</figure>
	</section>

	<div class="grid">
		<div class="main">
			<section class="card">
				<h3 class="eyebrow">Goal</h3>
				{#if intent.goal}<Markdown text={intent.goal} />{:else}<p class="empty">
						No goal written yet.
					</p>{/if}
			</section>

			<section class="card">
				<div class="head">
					<h3 class="eyebrow">Research</h3>
					{#if intent.research}
						<button class="chip" onclick={() => (researchOpen = !researchOpen)}>
							{researchOpen ? 'Collapse' : 'Read all'}
						</button>
					{/if}
				</div>
				{#if intent.research}
					<div class:clamp={!researchOpen}><Markdown text={intent.research} /></div>
				{:else}<p class="empty">No research yet.</p>{/if}
			</section>

			<section class="card">
				<div class="head">
					<h3 class="eyebrow">Trace</h3>
					<span class="count">{intent.trace.length} records</span>
				</div>
				{#if decided.length}
					<ul class="decisions">
						{#each decided as t (t.id)}
							<li>
								<span class="tag">Decided</span>
								<strong>{t.what}</strong>
								{#if t.why}<span class="why">{t.why}</span>{/if}
								{#if t.detail}<div class="detail"><Markdown text={t.detail} /></div>{/if}
							</li>
						{/each}
					</ul>
				{/if}
				{#if kindsPresent.length > 1}
					<div class="filters" role="group" aria-label="Trace filter">
						{#each ['all', ...kindsPresent] as k (k)}
							<button class="chip" class:on={traceFilter === k} onclick={() => (traceFilter = k)}>
								{k}
							</button>
						{/each}
					</div>
				{/if}
				<ol class="trace">
					{#each trace as t (t.id)}
						<li data-kind={t.kind}>
							<span class="mark"></span>
							<div>
								<p class="what"><span class="kind">{t.kind}</span>{t.what}</p>
								{#if t.why}<p class="why">{t.why}</p>{/if}
								{#if t.detail}<div class="detail"><Markdown text={t.detail} /></div>{/if}
								{#if t.evidence.length}
									<p class="evidence">
										{#each t.evidence as e (e)}<span>{e}</span>{/each}
									</p>
								{/if}
								<p class="when">
									{time(t.at)} · {t.actor}{#if t.outcome !== 'ok'}
										· {t.outcome}{/if}
								</p>
							</div>
						</li>
					{:else}
						<li class="empty">Nothing recorded yet.</li>
					{/each}
				</ol>
			</section>
		</div>

		<aside>
			<section class="card">
				<div class="head">
					<h3 class="eyebrow">Todos</h3>
					<span class="numeral">{todosDone}<small>/{intent.todos.length}</small></span>
				</div>
				<ul class="todos">
					{#each intent.todos as t (t.id)}
						<li class:done={t.done}>
							<span class="box">
								{#if t.done}<Icon name="check" size={13} />{/if}
							</span>
							{t.title}
						</li>
					{:else}
						<li class="empty">No todos yet.</li>
					{/each}
				</ul>
			</section>

			<section class="card">
				<h3 class="eyebrow">Gates</h3>
				<ul class="gates">
					{#each required as g (g.id)}
						<li>
							<span class="state" class:pass={g.pass} class:fail={g.pass === false}></span>
							<div>
								<p>{g.title}</p>
								<p class="sub">{g.name} · {g.runner} · {g.strength} · {g.rule}</p>
							</div>
						</li>
					{:else}
						<li class="empty">No gates referenced yet.</li>
					{/each}
				</ul>
				{#if global.length}
					<h4 class="eyebrow">Global guidelines</h4>
					<ul class="gates">
						{#each global as g (g.id)}
							<li>
								<span class="state guide"></span>
								<div>
									<p>{g.title}</p>
									<p class="sub">{g.name} · {g.strength}</p>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="card">
				<h3 class="eyebrow">Resources</h3>
				<ul class="resources">
					{#each intent.resources as r (r.id)}
						<li>
							<div>
								<p class="sub">
									{r.kind}{#if r.blob_hash}
										· b3:{r.blob_hash.slice(0, 8)}{/if}
								</p>
								<p class="title">{r.title}</p>
								{#if r.note}<p class="note">{r.note}</p>{/if}
							</div>
							{#if r.url}
								<a
									class="round"
									href={r.url}
									target="_blank"
									rel="noopener noreferrer"
									aria-label={`Open ${r.title}`}
								>
									<Icon name="arrow" size={16} />
								</a>
							{:else if r.blob_hash}
								<button
									class="round"
									aria-label={`Open ${r.title}`}
									onclick={() => openBlob(r.blob_hash!)}
								>
									<Icon name="file" size={16} />
								</button>
							{/if}
						</li>
					{:else}
						<li class="empty">No resources yet.</li>
					{/each}
				</ul>
			</section>
		</aside>
	</div>
{:else if !error}
	<p class="empty">Loading...</p>
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin-bottom: 1rem;
	}
	.error {
		color: var(--red);
	}
	.empty {
		color: var(--muted);
		margin: 0;
	}

	.hero {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 2rem;
		background: var(--navy);
		color: var(--navy-ink);
		border-radius: var(--radius);
		padding: 1.3rem 1.6rem;
		margin-bottom: 0.8rem;
		box-shadow: var(--shadow);
	}
	.hero .eyebrow {
		color: rgb(244 238 226 / 70%);
		margin: 0;
	}
	h2 {
		margin: 0.3rem 0;
		font-size: clamp(1.8rem, 3.2vw, 2.6rem);
		line-height: 1;
		color: var(--navy-ink);
	}
	.desc {
		margin: 0;
		font-size: 0.98rem;
		max-width: 46rem;
		color: rgb(244 238 226 / 88%);
	}
	.stepper {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 0.9rem 0 0;
		padding: 0;
	}
	.stepper li {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.15rem 0.55rem 0.15rem 0.15rem;
		border-radius: 999px;
		border: 1px solid rgb(244 238 226 / 18%);
		color: rgb(244 238 226 / 55%);
		font-size: 0.7rem;
	}
	.stepper .dot {
		width: 1.25rem;
		height: 1.25rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: rgb(244 238 226 / 10%);
	}
	.stepper li.done {
		color: rgb(244 238 226 / 85%);
	}
	.stepper li.now {
		background: var(--amber);
		border-color: var(--amber);
		color: var(--amber-ink);
		font-weight: 600;
	}
	.stepper li.now .dot {
		background: rgb(22 41 74 / 12%);
	}
	.ring {
		position: relative;
		margin: 0;
		flex: none;
	}
	.ring svg {
		transform: rotate(-90deg);
	}
	.ring circle {
		fill: none;
		stroke-width: 7;
	}
	.track {
		stroke: rgb(244 238 226 / 14%);
	}
	.fill {
		stroke: var(--amber);
		stroke-linecap: round;
		transition: stroke-dashoffset 0.6s ease;
	}
	.ring figcaption {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		text-align: center;
		font-size: 0.6rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: rgb(244 238 226 / 70%);
	}
	.big {
		font-family: var(--serif);
		font-size: 1.5rem;
		letter-spacing: 0;
		text-transform: none;
		color: var(--navy-ink);
	}

	.grid {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		gap: 0.8rem;
	}
	.card {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 1rem 1.2rem;
		margin-bottom: 0.8rem;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.6rem;
	}
	.card h3,
	.card h4 {
		margin: 0 0 0.6rem;
	}
	.head h3 {
		margin: 0;
	}
	.card h4 {
		margin-top: 1.3rem;
	}
	.count {
		font-size: 0.8rem;
		color: var(--muted);
	}
	.numeral {
		font-family: var(--serif);
		font-size: 1.6rem;
		line-height: 1;
		color: var(--green);
	}
	.numeral small {
		font-size: 0.9rem;
		color: var(--muted);
	}
	.chip {
		font-size: 0.75rem;
		padding: 0.25rem 0.75rem;
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.clamp {
		max-height: 9rem;
		overflow: hidden;
		mask-image: linear-gradient(to bottom, #000 60%, transparent);
	}

	ul,
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.decisions li {
		display: grid;
		gap: 0.2rem;
		padding: 0.5rem 0.75rem;
		margin-bottom: 0.4rem;
		font-size: 0.9rem;
		background: var(--card-2);
		border-left: 4px solid var(--amber);
		border-radius: 0 14px 14px 0;
	}
	.tag {
		font-size: 0.66rem;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--amber-dark);
	}
	.why {
		color: var(--muted);
		font-size: 0.88rem;
		margin: 0.1rem 0 0;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin: 1rem 0 0.4rem;
	}
	.trace li {
		display: grid;
		grid-template-columns: 1.2rem 1fr;
		gap: 0.5rem;
		padding: 0.45rem 0;
		font-size: 0.9rem;
		border-bottom: 1px solid var(--line);
	}
	.trace li:last-child {
		border-bottom: none;
	}
	.mark {
		width: 0.7rem;
		height: 0.7rem;
		margin-top: 0.35rem;
		border-radius: 50%;
		background: var(--navy);
	}
	.trace li[data-kind='decided'] .mark {
		background: var(--amber);
	}
	.trace li[data-kind='rejected'] .mark,
	.trace li[data-kind='blocked'] .mark {
		background: var(--red);
	}
	.trace li[data-kind='tested'] .mark,
	.trace li[data-kind='learned'] .mark {
		background: var(--green);
	}
	.trace li[data-kind='state'] .mark {
		background: var(--line);
		border: 2px solid var(--muted);
		box-sizing: border-box;
	}
	.trace p {
		margin: 0;
	}
	.what {
		color: var(--ink);
	}
	.kind {
		font-size: 0.66rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--muted);
		margin-right: 0.5rem;
	}
	.detail {
		margin-top: 0.5rem;
		padding: 0.7rem 0.9rem;
		background: var(--card-2);
		border-radius: 12px;
		font-size: 0.9rem;
	}
	.evidence {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-top: 0.4rem !important;
	}
	.evidence span {
		font-size: 0.72rem;
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		border: 1px solid var(--line);
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.trace .when {
		font-size: 0.75rem;
		color: var(--muted);
		margin-top: 0.2rem;
	}

	.todos li {
		display: flex;
		gap: 0.6rem;
		align-items: flex-start;
		padding: 0.25rem 0;
		font-size: 0.88rem;
		color: var(--ink);
	}
	.box {
		flex: none;
		width: 1.1rem;
		height: 1.1rem;
		margin-top: 0.1rem;
		border-radius: 50%;
		border: 1.5px solid var(--line);
		display: grid;
		place-items: center;
	}
	.todos li.done {
		color: var(--muted);
		text-decoration: line-through;
	}
	.todos li.done .box {
		background: var(--green);
		border-color: var(--green);
		color: #fff;
	}
	.gates li {
		display: flex;
		gap: 0.6rem;
		padding: 0.3rem 0;
		font-size: 0.88rem;
	}
	.gates p,
	.resources p {
		margin: 0;
	}
	.state {
		flex: none;
		width: 0.8rem;
		height: 0.8rem;
		margin-top: 0.35rem;
		border-radius: 50%;
		border: 2px solid var(--muted);
		box-sizing: border-box;
	}
	.state.pass {
		background: var(--green);
		border-color: var(--green);
	}
	.state.fail {
		background: var(--red);
		border-color: var(--red);
	}
	.state.guide {
		border-style: dashed;
	}
	.sub {
		font-size: 0.72rem;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.resources li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.45rem 0;
		font-size: 0.88rem;
		border-bottom: 1px solid var(--line);
	}
	.resources li:last-child {
		border-bottom: none;
	}
	.resources .title {
		color: var(--ink);
		font-weight: 500;
	}
	.resources .note {
		font-size: 0.82rem;
		color: var(--muted);
		margin-top: 0.2rem;
	}
	a.round {
		flex: none;
		width: 1.8rem;
		height: 1.8rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--amber);
		color: var(--amber-ink);
	}

	@media (max-width: 900px) {
		.hero {
			flex-direction: column;
			align-items: flex-start;
			padding: 1.8rem;
		}
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
