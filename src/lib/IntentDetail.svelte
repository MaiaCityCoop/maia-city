<script lang="ts">
	import { onMount } from 'svelte';
	import type { Me } from './api';
	import { op, STATE_LABEL, STATES, type IntentDetail, type State } from './intents.svelte';

	let { me, name, onClose }: { me: Me; name: string; onClose: () => void } = $props();
	const isAdmin = $derived(me.role === 'admin');

	let intent = $state<IntentDetail | null>(null);
	let error = $state<string | null>(null);
	let editing = $state<'title' | 'goal' | 'research' | null>(null);
	let draft = $state({ title: '', description: '', goal: '', research: '' });
	let researchOpen = $state(false);
	let newTodo = $state('');
	let newLink = $state({ title: '', url: '', kind: 'article' });
	let newTrace = $state({ kind: 'note', what: '', why: '', outcome: 'ok' });
	let traceFilter = $state<string>('all');

	const decided = $derived(intent?.trace.filter((t) => t.kind === 'decided') ?? []);
	const trace = $derived(
		intent?.trace.filter((t) => traceFilter === 'all' || t.kind === traceFilter) ?? []
	);
	const required = $derived(intent?.gates.filter((g) => g.required) ?? []);
	const global = $derived(intent?.gates.filter((g) => g.scope === 'global') ?? []);
	const passed = $derived(required.filter((g) => g.pass).length);
	const todosDone = $derived(intent?.todos.filter((t) => t.done).length ?? 0);

	async function load() {
		try {
			intent = await op<IntentDetail>('intent.get', { intent: name });
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function act(name: string, input: object) {
		error = null;
		try {
			await op(name, input);
			await load();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	function edit(field: 'title' | 'goal' | 'research') {
		if (!intent) return;
		draft = {
			title: intent.title,
			description: intent.description,
			goal: intent.goal,
			research: intent.research
		};
		editing = field;
	}

	async function save() {
		if (!intent) return;
		const field = editing;
		editing = null;
		await act(
			'intent.update',
			field === 'title'
				? { intent: intent.id, title: draft.title, description: draft.description }
				: { intent: intent.id, [field!]: draft[field!] }
		);
	}

	async function upload(file: File) {
		if (!intent) return;
		error = null;
		try {
			const base64 = await new Promise<string>((resolve, reject) => {
				const r = new FileReader();
				r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
				r.onerror = () => reject(r.error);
				r.readAsDataURL(file);
			});
			const { hash } = await op<{ hash: string }>('blob.put', {
				base64,
				contentType: file.type || 'application/octet-stream'
			});
			await act('resource.add', {
				intent: intent.id,
				kind: 'file',
				title: file.name,
				blob_hash: hash
			});
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function openBlob(hash: string) {
		const { url } = await op<{ url: string }>('blob.url', { hash });
		window.open(url, '_blank', 'noopener');
	}

	const time = (iso: string) =>
		new Date(iso).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });

	onMount(load);
</script>

<p><button class="back" onclick={onClose}>&larr; Intents</button></p>
{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if intent}
	<header>
		<div class="line">
			<span class="name">{intent.name}</span>
			{#if isAdmin}
				<select
					aria-label="State"
					value={intent.state}
					onchange={(e) =>
						act('intent.move', { intent: intent!.id, state: e.currentTarget.value as State })}
				>
					{#each [...STATES, 'archived' as const] as s (s)}
						<option value={s}>{STATE_LABEL[s]}</option>
					{/each}
				</select>
			{:else}
				<span class="state">{STATE_LABEL[intent.state]}</span>
			{/if}
			<span class="progress" title="gates reached">
				<span class="bar">
					<span style:width={required.length ? `${(100 * passed) / required.length}%` : '0'}></span>
				</span>
				{passed}/{required.length} gates
			</span>
			{#if intent.pr_number}<span class="muted">PR #{intent.pr_number}</span>{/if}
			{#if intent.branch}<span class="muted">{intent.branch}</span>{/if}
		</div>
		{#if editing === 'title'}
			<form
				class="stack"
				onsubmit={(e) => {
					e.preventDefault();
					save();
				}}
			>
				<input bind:value={draft.title} maxlength="120" aria-label="Title" />
				<input bind:value={draft.description} maxlength="280" aria-label="Description" />
				<div>
					<button type="submit">Save</button>
					<button type="button" onclick={() => (editing = null)}>Cancel</button>
				</div>
			</form>
		{:else}
			<h2>{intent.title}</h2>
			<p class="desc">{intent.description || 'No description yet.'}</p>
			{#if isAdmin}<button class="small" onclick={() => edit('title')}>Edit title</button>{/if}
		{/if}
	</header>

	<div class="grid">
		<div class="main">
			<section>
				<h3>
					Goal {#if isAdmin && editing !== 'goal'}<button
							class="small"
							onclick={() => edit('goal')}
						>
							Edit
						</button>{/if}
				</h3>
				{#if editing === 'goal'}
					<textarea bind:value={draft.goal} rows="8" aria-label="Goal"></textarea>
					<div>
						<button onclick={save}>Save</button>
						<button onclick={() => (editing = null)}>Cancel</button>
					</div>
				{:else}
					<div class="md">{intent.goal || 'No goal written yet.'}</div>
				{/if}
			</section>

			<section>
				<h3>
					Research
					<button class="small" onclick={() => (researchOpen = !researchOpen)}>
						{researchOpen ? 'Collapse' : 'Expand'}
					</button>
					{#if isAdmin && editing !== 'research'}<button
							class="small"
							onclick={() => edit('research')}
						>
							Edit
						</button>{/if}
				</h3>
				{#if editing === 'research'}
					<textarea bind:value={draft.research} rows="16" aria-label="Research"></textarea>
					<div>
						<button onclick={save}>Save</button>
						<button onclick={() => (editing = null)}>Cancel</button>
					</div>
				{:else}
					<div class="md" class:clamp={!researchOpen}>{intent.research || 'No research yet.'}</div>
				{/if}
			</section>

			<section>
				<h3>Todos <span class="muted">{todosDone}/{intent.todos.length}</span></h3>
				<ul class="todos">
					{#each intent.todos as t (t.id)}
						<li>
							<label>
								<input
									type="checkbox"
									checked={t.done}
									disabled={!isAdmin}
									onchange={(e) => act('todo.update', { id: t.id, done: e.currentTarget.checked })}
								/>
								<span class:done={t.done}>{t.title}</span>
							</label>
							{#if isAdmin}<button
									class="small danger"
									aria-label="Remove todo"
									onclick={() => act('todo.remove', { id: t.id })}
								>
									x
								</button>{/if}
						</li>
					{/each}
				</ul>
				{#if isAdmin}
					<form
						class="row"
						onsubmit={(e) => {
							e.preventDefault();
							const title = newTodo.trim();
							newTodo = '';
							if (title) act('todo.add', { intent: intent!.id, title });
						}}
					>
						<input bind:value={newTodo} placeholder="New todo" maxlength="200" />
						<button type="submit">Add</button>
					</form>
				{/if}
			</section>

			<section>
				<h3>Trace</h3>
				{#if decided.length}
					<ul class="pinned">
						{#each decided as t (t.id)}<li>
								<strong>decided</strong>
								{t.what}{#if t.why}
									<span class="muted">because {t.why}</span>{/if}
							</li>{/each}
					</ul>
				{/if}
				<div class="filters" role="group" aria-label="Trace filter">
					{#each ['all', 'decided', 'tried', 'rejected', 'tested', 'learned', 'blocked', 'measured', 'state', 'note'] as k (k)}
						<button class="small" class:on={traceFilter === k} onclick={() => (traceFilter = k)}>
							{k}
						</button>
					{/each}
				</div>
				<ol class="trace">
					{#each trace as t (t.id)}
						<li data-kind={t.kind}>
							<span class="when">{time(t.at)}</span>
							<span class="kind">{t.kind}</span>
							<span class="what">
								{t.what}{#if t.why}
									<span class="muted">because {t.why}</span>{/if}
							</span>
							<span class="who muted">
								{t.actor}{#if t.outcome !== 'ok'}
									· {t.outcome}{/if}
							</span>
						</li>
					{:else}
						<li class="muted">Nothing recorded yet.</li>
					{/each}
				</ol>
				{#if isAdmin}
					<form
						class="row wrap"
						onsubmit={(e) => {
							e.preventDefault();
							const what = newTrace.what.trim();
							if (!what) return;
							act('trace.append', {
								intent: intent!.id,
								...newTrace,
								what,
								why: newTrace.why.trim() || undefined
							});
							newTrace = { ...newTrace, what: '', why: '' };
						}}
					>
						<select bind:value={newTrace.kind} aria-label="Trace kind">
							{#each ['note', 'tried', 'rejected', 'tested', 'decided', 'learned', 'blocked', 'measured'] as k (k)}<option>
									{k}
								</option>{/each}
						</select>
						<input bind:value={newTrace.what} placeholder="What (one line)" maxlength="200" />
						<input bind:value={newTrace.why} placeholder="Why (optional)" maxlength="200" />
						<select bind:value={newTrace.outcome} aria-label="Outcome">
							<option>ok</option><option>fail</option><option>open</option>
						</select>
						<button type="submit">Record</button>
					</form>
				{/if}
			</section>
		</div>

		<aside>
			<section>
				<h3>Gates <span class="muted">{passed}/{required.length}</span></h3>
				<ul class="gates">
					{#each required as g (g.id)}
						<li>
							<span class="dot" class:pass={g.pass} class:fail={g.pass === false}></span><span
								class="muted"
							>
								{g.name}
							</span>
							{g.title} <span class="muted">{g.runner} · {g.strength}</span>
						</li>
					{:else}
						<li class="muted">No gates referenced yet.</li>
					{/each}
				</ul>
				{#if global.length}
					<h4>Global guidelines</h4>
					<ul class="gates">
						{#each global as g (g.id)}
							<li>
								<span class="muted">{g.name}</span>
								{g.title} <span class="muted">{g.strength}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section>
				<h3>Resources</h3>
				<ul class="resources">
					{#each intent.resources as r (r.id)}
						<li>
							<span class="kind">{r.kind}</span>
							{#if r.url}<a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>
							{:else if r.blob_hash}<button class="link" onclick={() => openBlob(r.blob_hash!)}>
									{r.title}
								</button>
								<span class="muted" title={r.blob_hash}>b3:{r.blob_hash.slice(0, 8)}</span>
							{:else}<span>{r.title}</span>{/if}
							{#if isAdmin}<button
									class="small danger"
									aria-label="Unlink resource"
									onclick={() => act('ref.remove', { from: intent!.id, rel: 'resource', to: r.id })}
								>
									x
								</button>{/if}
							{#if r.note}<div class="muted note">{r.note}</div>{/if}
						</li>
					{:else}
						<li class="muted">No resources yet.</li>
					{/each}
				</ul>
				{#if isAdmin}
					<form
						class="stack"
						onsubmit={(e) => {
							e.preventDefault();
							if (!newLink.url.trim()) return;
							act('resource.add', {
								intent: intent!.id,
								kind: newLink.kind,
								title: newLink.title.trim() || newLink.url.trim(),
								url: newLink.url.trim()
							});
							newLink = { ...newLink, title: '', url: '' };
						}}
					>
						<input bind:value={newLink.url} placeholder="https://..." aria-label="Link URL" />
						<div class="row">
							<input
								bind:value={newLink.title}
								placeholder="Title"
								maxlength="200"
								aria-label="Link title"
							/>
							<select bind:value={newLink.kind} aria-label="Link kind">
								{#each ['article', 'paper', 'doc', 'issue', 'pr', 'design', 'code', 'video', 'other'] as k (k)}<option>
										{k}
									</option>{/each}
							</select>
						</div>
						<div class="row">
							<button type="submit">Add link</button>
							<label class="file">
								Upload file<input
									type="file"
									onchange={(e) => {
										const f = e.currentTarget.files?.[0];
										e.currentTarget.value = '';
										if (f) upload(f);
									}}
								/>
							</label>
						</div>
					</form>
				{/if}
			</section>
		</aside>
	</div>
{:else if !error}
	<p>Loading...</p>
{/if}

<style>
	.back {
		font-size: 0.85rem;
	}
	.error {
		color: var(--red);
	}
	header {
		margin-bottom: 1rem;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.7rem;
		font-size: 0.85rem;
	}
	.name,
	.muted {
		color: var(--muted);
	}
	h2 {
		margin: 0.5rem 0 0.3rem;
		font-size: 2.8rem;
		line-height: 1.05;
	}
	.desc {
		margin: 0 0 0.6rem;
		font-size: 1.1rem;
		color: var(--text);
	}
	.progress {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
	}
	.bar {
		display: inline-block;
		width: 120px;
		height: 8px;
		border-radius: 4px;
		background: var(--line);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--green);
	}
	.grid {
		display: grid;
		grid-template-columns: 2fr 1fr;
		gap: 1rem;
	}
	section {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 1.3rem 1.4rem;
		margin-bottom: 1rem;
	}
	h3 {
		font-size: 0.72rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--muted);
		margin: 0 0 0.8rem;
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	h4 {
		font-size: 0.8rem;
		margin: 0.8rem 0 0.3rem;
		color: var(--muted);
	}
	.md {
		white-space: pre-wrap;
		font-size: 0.9rem;
		line-height: 1.45;
	}
	.clamp {
		display: -webkit-box;
		-webkit-line-clamp: 6;
		line-clamp: 6;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	textarea,
	.stack input {
		width: 100%;
		box-sizing: border-box;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.row {
		display: flex;
		gap: 0.4rem;
		margin-top: 0.4rem;
	}
	.row input {
		flex: 1;
	}
	.wrap {
		flex-wrap: wrap;
	}
	ul,
	ol {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.todos li,
	.resources li,
	.gates li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		padding: 0.2rem 0;
		font-size: 0.88rem;
	}
	.todos label {
		flex: 1;
		display: flex;
		gap: 0.4rem;
		align-items: center;
	}
	.done {
		text-decoration: line-through;
		color: var(--muted);
	}
	.pinned li {
		font-size: 0.85rem;
		padding: 0.2rem 0.4rem;
		border-left: 3px solid var(--amber);
		background: var(--card-2);
		border-radius: 0 10px 10px 0;
		margin-bottom: 0.3rem;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin: 0.4rem 0;
	}
	.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.trace li {
		display: grid;
		grid-template-columns: 7.5rem 5.5rem 1fr auto;
		gap: 0.5rem;
		font-size: 0.82rem;
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--line);
	}
	.kind {
		color: var(--navy);
		font-size: 0.78rem;
	}
	.trace li[data-kind='decided'] .kind {
		color: #9a6a0b;
	}
	.trace li[data-kind='rejected'] .kind {
		color: var(--red);
	}
	.when {
		color: var(--muted);
	}
	.dot {
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 50%;
		border: 1px solid var(--muted);
		display: inline-block;
	}
	.dot.pass {
		background: var(--green);
		border-color: var(--green);
	}
	.dot.fail {
		background: var(--red);
		border-color: var(--red);
	}
	.note {
		width: 100%;
		font-size: 0.78rem;
	}
	.small {
		font-size: 0.75rem;
		padding: 0.1rem 0.45rem;
	}
	.danger {
		color: var(--red);
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--navy);
		cursor: pointer;
	}
	a {
		color: var(--navy);
	}
	.file {
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 0.2rem 0.5rem;
		cursor: pointer;
		font-size: 0.85rem;
	}
	.file input {
		display: none;
	}
	@media (max-width: 800px) {
		.grid {
			grid-template-columns: 1fr;
		}
		.trace li {
			grid-template-columns: 1fr;
			gap: 0.1rem;
		}
	}
</style>
