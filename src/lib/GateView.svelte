<script lang="ts">
	// One gate: what it demands, its source, the ratchet, its verdicts and who requires it (I-17).
	// Measured gates lead with latest, limit and baseline as large numbers over their trend (I-52).
	import { onMount } from 'svelte';
	import { chart, formatValue } from './gate-numbers';
	import Icon from './Icon.svelte';
	import Markdown from './Markdown.svelte';
	import { op, REPO, since } from './intents.svelte';

	let {
		name,
		onClose,
		onIntent
	}: { name: string; onClose: () => void; onIntent: (name: string) => void } = $props();

	type Gate = {
		id: string;
		name: string;
		title: string;
		description: string;
		runner: string;
		rule: string;
		strength: string;
		scope: string;
		state: string;
		baseline: number | null;
		def_hash: string | null;
		activated_by: string | null;
		activated_at: string | null;
		defs: {
			def_hash: string;
			rule: string;
			tolerance: number;
			spec: { path: string; name?: string };
			source_hash: string;
			created_at: string;
		}[];
		baselines: { value: number; commit_sha: string; at: string }[];
		verdicts: {
			id: string;
			commit_sha: string;
			ref: string;
			pr_number: number | null;
			value: number;
			limit_value: number;
			pass: boolean;
			judge: string;
			at: string;
			/** I-75: the run log, kept only for a failing verdict. */
			log_hash: string | null;
		}[];
		required_by: { id: string; name: string; title: string; state: string }[];
	};

	let g = $state<Gate | null>(null);
	let source = $state<string | null>(null);
	/** The failed verdict whose run log is open, and that log. */
	let log = $state<{ id: string; text: string } | null>(null);

	async function openLog(id: string, hash: string) {
		if (log?.id === id) return (log = null);
		const text = (await op<{ text: string }>('blob.text', { hash }).catch(() => null))?.text;
		log = { id, text: text ?? 'The log could not be read.' };
	}
	let error = $state<string | null>(null);
	const active = $derived(g?.defs.find((d) => d.def_hash === g?.def_hash) ?? g?.defs[0]);
	const isGuide = $derived(g?.runner === 'review' || g?.runner === 'manual');

	const latest = $derived(g?.verdicts[0]);
	/** Verdicts on main, oldest first: the system's own history (PR runs are listed, not plotted). */
	const onMain = $derived((g?.verdicts ?? []).filter((v) => v.pr_number == null).reverse());
	const TREND = { w: 600, h: 120 };
	/** Value and limit on one scale; the limit only where every verdict recorded one. */
	const trend = $derived.by(() => {
		const values = onMain.map((v) => Number(v.value));
		const limits = onMain.every((v) => v.limit_value != null)
			? onMain.map((v) => Number(v.limit_value))
			: [];
		const value = chart(values, TREND.w, TREND.h, limits);
		if (!value) return null;
		return { value, limit: chart(limits, TREND.w, TREND.h, values) };
	});

	/** The ratchet as a step line: every baseline in order (it only moves one way). */
	const steps = $derived.by(() => {
		const b = g?.baselines.map((x) => Number(x.value)) ?? [];
		if (b.length < 2) return null;
		const min = Math.min(...b);
		const max = Math.max(...b);
		const span = max - min || 1;
		const w = 300;
		const h = 60;
		const pts = b.flatMap((v, i) => {
			const x = (i / (b.length - 1)) * w;
			const y = h - ((v - min) / span) * h;
			return i === 0 ? [`${x},${y}`] : [`${x},${h - ((b[i - 1] - min) / span) * h}`, `${x},${y}`];
		});
		return { w, h, pts: pts.join(' ') };
	});

	/** Versions defined after the active one, waiting for a person (I-53). */
	const waiting = (d: { def_hash: string; created_at: string }) =>
		!!g && d.def_hash !== g.def_hash && (!active || d.created_at > active.created_at);
	let busy = $state(false);

	/** A person approves a version or retires the gate; agents are refused (needs_person). */
	async function decide(call: () => Promise<unknown>) {
		busy = true;
		try {
			await call();
			await load();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	onMount(() => load());

	async function load() {
		try {
			g = await op<Gate>('gate.get', { id: name });
			const hash =
				g.defs.find((d) => d.def_hash === g!.def_hash)?.source_hash ?? g.defs[0]?.source_hash;
			if (hash)
				source =
					(await op<{ text: string }>('blob.text', { hash }).catch(() => null))?.text ?? null;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
</script>

<button class="back" onclick={onClose}><Icon name="back" size={16} /> Gates</button>
{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if g}
	<section class="head">
		<p class="eyebrow">{g.name} · {g.scope} · {g.runner} · {g.strength} · {g.state}</p>
		<h2>{g.title}</h2>
		{#if g.description}<p class="desc">{g.description}</p>{/if}
		<div class="facts">
			{#if !isGuide}
				<span><strong>Rule</strong> value {g.rule}</span>
				{#if active?.tolerance}<span>
						<strong>Slack</strong>
						{Number(active.tolerance) * 100}%
					</span>{/if}
				<span><strong>Baseline</strong> {g.baseline ?? 'none yet'}</span>
			{/if}
			{#if active}<span><strong>Source</strong> {active.spec.path}</span>{/if}
			{#if g.def_hash}<span class="hash">
					<strong>Version</strong> b3:{g.def_hash.slice(0, 12)}
				</span>{/if}
		</div>
	</section>

	{#if !isGuide}
		<section class="numbers" data-pass={latest?.pass ?? null}>
			<div class="figures">
				<div class="figure latest">
					<span class="label">Latest</span>
					<span class="big">{formatValue(latest?.value)}</span>
					{#if latest}<small>
							{latest.pr_number ? `PR #${latest.pr_number}` : 'main'} · {latest.commit_sha.slice(
								0,
								7
							)}
							· {since(latest.at)}
						</small>{/if}
				</div>
				<div class="figure">
					<span class="label">Limit</span>
					<span class="big">{formatValue(latest?.limit_value)}</span>
					<small>rule {g.rule}</small>
				</div>
				<div class="figure">
					<span class="label">Baseline</span>
					<span class="big">{formatValue(g.baseline)}</span>
					<small>
						{g.baseline == null ? 'set by the first pass on main' : 'best value on main'}
					</small>
				</div>
			</div>
			{#if trend}
				<svg
					class="trend"
					viewBox={`-4 -4 ${TREND.w + 8} ${TREND.h + 8}`}
					preserveAspectRatio="none"
					aria-label={`Value on main over ${onMain.length} commits, with its limit`}
				>
					{#if trend.limit}<polyline class="limit-line" points={trend.limit.points} />{/if}
					<polyline class="value-line" points={trend.value.points} />
				</svg>
				<p class="legend">
					<span class="key value"></span> value <span class="key limit"></span> limit · last {onMain.length}
					runs on main
				</p>
			{:else}
				<p class="empty">The trend appears after two runs on main.</p>
			{/if}
		</section>
	{/if}

	<div class="grid">
		<div>
			<section class="card">
				<h3 class="eyebrow">{isGuide ? 'Guideline' : 'Source'}</h3>
				{#if source == null}
					<p class="empty">Source not available.</p>
				{:else if isGuide}
					<Markdown text={source} />
				{:else}
					<pre>{source}</pre>
				{/if}
			</section>

			{#if !isGuide}
				<section class="card">
					<h3 class="eyebrow">Verdicts</h3>
					<ul class="verdicts">
						{#each g.verdicts as v (v.id)}
							<li data-pass={v.pass}>
								<span class="dot"></span>
								<span class="v">{v.value} <small>limit {v.limit_value}</small></span>
								<a
									href={`${REPO}/commit/${v.commit_sha}`}
									target="_blank"
									rel="noopener noreferrer"
								>
									{v.commit_sha.slice(0, 7)}
								</a>
								<span class="where">{v.pr_number ? `PR #${v.pr_number}` : 'main'}</span>
								<span class="when">
									{since(v.at)} · {v.judge}
									{#if v.log_hash}
										<button class="log" onclick={() => openLog(v.id, v.log_hash!)}>
											{log?.id === v.id ? 'Hide log' : 'Log'}
										</button>
									{/if}
								</span>
								{#if log?.id === v.id}<pre class="runlog">{log.text}</pre>{/if}
							</li>
						{:else}
							<li class="empty">Not measured yet.</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>

		<aside>
			{#if !isGuide}
				<section class="card">
					<h3 class="eyebrow">Ratchet</h3>
					{#if steps}
						<svg
							viewBox={`-4 -4 ${steps.w + 8} ${steps.h + 8}`}
							class="ratchet"
							aria-label="Baseline history"
						>
							<polyline points={steps.pts} />
						</svg>
					{/if}
					<ul class="baselines">
						{#each g.baselines as b (b.at)}
							<li>{b.value} <small>{b.commit_sha.slice(0, 7)} · {since(b.at)}</small></li>
						{:else}
							<li class="empty">No baseline yet: it is set by the first passing run on main.</li>
						{/each}
					</ul>
				</section>
			{/if}

			<section class="card">
				<h3 class="eyebrow">Required by</h3>
				<ul class="intents">
					{#each g.required_by as i (i.id)}
						<li>
							<button class="link" onclick={() => onIntent(i.name)}>
								<span class="tag">{i.name}</span>{i.title}
							</button>
						</li>
					{:else}
						<li class="empty">
							{g.scope === 'global' ? 'Every intent (global).' : 'No intent yet.'}
						</li>
					{/each}
				</ul>
			</section>

			<section class="card">
				<h3 class="eyebrow">Versions</h3>
				<ul class="defs">
					{#each g.defs as d (d.def_hash)}
						<li class:on={d.def_hash === g.def_hash}>
							b3:{d.def_hash.slice(0, 10)} <small>{d.rule} · {since(d.created_at)}</small>
							{#if waiting(d)}
								<button
									class="decide"
									disabled={busy}
									title="A new test for this gate waits for a person's approval"
									onclick={() =>
										decide(() => op('gate.activate', { id: g!.id, def_hash: d.def_hash }))}
								>
									Approve
								</button>
							{/if}
						</li>
					{/each}
				</ul>
				{#if g.state === 'active'}
					<button
						class="decide"
						disabled={busy}
						onclick={() =>
							confirm(`Retire ${g!.name}? It stops being measured.`) &&
							decide(() => op('gate.retire', { id: g!.id }))}
					>
						Retire
					</button>
				{/if}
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
		margin-bottom: 0.8rem;
	}
	.error {
		color: var(--red);
	}
	.empty {
		color: var(--muted);
		margin: 0;
	}
	.head {
		padding: 1.3rem 1.6rem;
		margin-bottom: 0.8rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	.head .eyebrow {
		margin: 0;
	}
	h2 {
		margin: 0.3rem 0;
		font-size: clamp(1.6rem, 3vw, 2.4rem);
		line-height: 1.05;
	}
	.desc {
		margin: 0;
		max-width: 52rem;
		color: var(--text);
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1.2rem;
		margin-top: 0.8rem;
		font-size: 0.85rem;
		color: var(--text);
	}
	.facts strong {
		font-size: 0.62rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--muted);
		font-weight: 500;
		margin-right: 0.3rem;
	}
	.hash {
		font-family: ui-monospace, monospace;
	}
	.numbers {
		padding: 1.2rem 1.6rem;
		margin-bottom: 0.8rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	.figures {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem 3rem;
		margin-bottom: 0.9rem;
	}
	.figure {
		display: grid;
		gap: 0.2rem;
	}
	.label {
		font-size: 0.62rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.big {
		font-size: clamp(2.4rem, 5vw, 3.6rem);
		font-weight: 600;
		line-height: 1;
		color: var(--ink);
		font-variant-numeric: tabular-nums;
	}
	[data-pass='true'] .latest .big {
		color: var(--green);
	}
	[data-pass='false'] .latest .big {
		color: var(--red);
	}
	.trend {
		width: 100%;
		height: 8rem;
	}
	.trend polyline {
		fill: none;
		vector-effect: non-scaling-stroke;
	}
	.value-line {
		stroke: var(--navy);
		stroke-width: 2.5;
	}
	.limit-line {
		stroke: var(--red);
		stroke-width: 1.5;
		stroke-dasharray: 6 4;
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		margin: 0.3rem 0 0;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.key {
		display: inline-block;
		width: 1rem;
		border-top: 2.5px solid var(--navy);
	}
	.key.limit {
		margin-left: 0.6rem;
		border-top: 1.5px dashed var(--red);
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		gap: 0.8rem;
	}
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
	pre {
		margin: 0;
		max-height: 60vh;
		overflow: auto;
		padding: 0.8rem;
		border-radius: var(--radius-sm);
		background: var(--card-2);
		font-size: 0.78rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.verdicts li {
		display: grid;
		grid-template-columns: 0.8rem 7rem 4.5rem 4.5rem 1fr;
		gap: 0.6rem;
		align-items: center;
		padding: 0.35rem 0;
		font-size: 0.85rem;
		border-bottom: 1px solid var(--line);
	}
	.log {
		margin-left: 0.4rem;
		padding: 0.05rem 0.45rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: none;
		color: var(--red);
		font: inherit;
		font-size: 0.78rem;
		cursor: pointer;
	}
	.runlog {
		grid-column: 1 / -1;
		max-height: 20rem;
		overflow: auto;
		white-space: pre-wrap;
	}
	.verdicts li:last-child {
		border-bottom: none;
	}
	.dot {
		width: 0.65rem;
		height: 0.65rem;
		border-radius: 50%;
		background: var(--red);
	}
	[data-pass='true'] .dot {
		background: var(--green);
	}
	.v {
		color: var(--ink);
	}
	small {
		color: var(--muted);
		font-size: 0.72rem;
	}
	.where,
	.when {
		font-size: 0.75rem;
		color: var(--muted);
	}
	a {
		font-family: ui-monospace, monospace;
		font-size: 0.78rem;
	}
	.ratchet {
		width: 100%;
		height: 5rem;
		margin-bottom: 0.5rem;
	}
	.ratchet polyline {
		fill: none;
		stroke: var(--navy);
		stroke-width: 2;
	}
	.baselines li,
	.defs li {
		padding: 0.25rem 0;
		font-size: 0.85rem;
		color: var(--ink);
	}
	.defs li {
		font-family: ui-monospace, monospace;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.decide {
		margin-left: 0.4rem;
		font-size: 0.75rem;
	}
	.defs li.on {
		color: var(--ink);
	}
	.link {
		all: unset;
		cursor: pointer;
		display: block;
		padding: 0.3rem 0;
		font-size: 0.88rem;
		color: var(--ink);
	}
	.link:hover {
		text-decoration: underline;
	}
	.tag {
		font-size: 0.62rem;
		letter-spacing: 0.12em;
		color: var(--muted);
		margin-right: 0.45rem;
	}
	@media (max-width: 900px) {
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
