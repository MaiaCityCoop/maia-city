<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { Me } from './api';
	import { Board, type Status, type Todo } from './board.svelte';
	import TestUpload from './TestUpload.svelte';

	let { me }: { me: Me } = $props();
	const isAdmin = $derived(me.role === 'admin');

	const board = new Board();
	const columns: { status: Status; label: string }[] = [
		{ status: 'todo', label: 'To do' },
		{ status: 'doing', label: 'Doing' },
		{ status: 'done', label: 'Done' }
	];
	const order: Status[] = ['todo', 'doing', 'done'];

	let newTitle = $state('');
	let editing = $state<string | null>(null);
	let editTitle = $state('');
	let error = $state<string | null>(null);

	const byStatus = (s: Status) => board.todos.filter((t) => t.status === s);

	async function act(fn: () => Promise<unknown>) {
		error = null;
		try {
			await fn();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	function move(t: Todo, dir: -1 | 1) {
		const next = order[order.indexOf(t.status) + dir];
		if (next) act(() => board.update(t.id, { status: next }));
	}

	async function openAttachment(t: Todo) {
		await act(async () => window.open(await board.attachmentUrl(t.id), '_blank', 'noopener'));
	}

	onMount(() => act(() => board.start()));
	onDestroy(() => board.stop());
</script>

<p class="status" data-status={board.status}>
	● {board.status}{#if !isAdmin}
		· read only{/if}
</p>
{#if board.error || error}<p class="error" role="alert">{board.error ?? error}</p>{/if}

{#if isAdmin}
	<TestUpload />
	<form
		class="add"
		onsubmit={(e) => {
			e.preventDefault();
			const title = newTitle.trim();
			newTitle = '';
			if (title) act(() => board.add(title));
		}}
	>
		<input bind:value={newTitle} placeholder="New task" maxlength="200" />
		<button type="submit">Add</button>
	</form>
{/if}

<div class="board">
	{#each columns as col (col.status)}
		<section>
			<h2>{col.label} <span>{byStatus(col.status).length}</span></h2>
			{#each byStatus(col.status) as t (t.id)}
				<article>
					{#if editing === t.id}
						<form
							onsubmit={(e) => {
								e.preventDefault();
								editing = null;
								act(() => board.update(t.id, { title: editTitle }));
							}}
						>
							<input bind:value={editTitle} maxlength="200" />
						</form>
					{:else}
						<p>{t.title}</p>
					{/if}
					{#if t.attachment_name}
						<button class="link" onclick={() => openAttachment(t)}>📎 {t.attachment_name}</button>
					{/if}
					{#if isAdmin}
						<div class="actions">
							<button
								onclick={() => move(t, -1)}
								disabled={t.status === 'todo'}
								aria-label="Move left"
							>
								←
							</button>
							<button
								onclick={() => move(t, 1)}
								disabled={t.status === 'done'}
								aria-label="Move right"
							>
								→
							</button>
							<button
								onclick={() => {
									editing = t.id;
									editTitle = t.title;
								}}
							>
								Edit
							</button>
							<label class="file">
								Attach
								<input
									type="file"
									onchange={(e) => {
										const f = e.currentTarget.files?.[0];
										if (f) act(() => board.attach(t.id, f));
									}}
								/>
							</label>
							<button class="danger" onclick={() => act(() => board.remove(t.id))}>Delete</button>
						</div>
					{/if}
				</article>
			{/each}
		</section>
	{/each}
</div>

<style>
	.status {
		color: #a0a4ae;
		font-size: 0.85rem;
	}
	.status[data-status='live'] {
		color: #5fd38d;
	}
	.error {
		color: #ff7a7a;
	}
	.add {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}
	.add input {
		flex: 1;
	}
	.board {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 1rem;
	}
	section {
		background: #171a21;
		border: 1px solid #262a33;
		border-radius: 10px;
		padding: 0.8rem;
		min-height: 200px;
	}
	h2 {
		font-size: 0.95rem;
		margin: 0 0 0.6rem;
	}
	h2 span {
		color: #6b7080;
	}
	article {
		background: #1f232c;
		border-radius: 8px;
		padding: 0.6rem;
		margin-bottom: 0.5rem;
	}
	article p {
		margin: 0 0 0.4rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.actions button,
	.file {
		font-size: 0.8rem;
		padding: 0.2rem 0.5rem;
	}
	.file {
		border: 1px solid #3a3f4b;
		border-radius: 6px;
		cursor: pointer;
	}
	.file input {
		display: none;
	}
	.danger {
		color: #ff7a7a;
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		color: #6cc4ff;
		font-size: 0.85rem;
		margin-bottom: 0.4rem;
	}
	@media (max-width: 700px) {
		.board {
			grid-template-columns: 1fr;
		}
	}
</style>
