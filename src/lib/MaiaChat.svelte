<script lang="ts">
	// Talk to avenMAIA (I-30). The one deliberate text input in the app (G-5 allows exactly this
	// file): everything she does goes through maia.chat, as you, marked as agent avenMAIA.
	import { ApiError } from './api.ts';
	import { op } from './intents.svelte.ts';

	type Msg = { role: 'user' | 'assistant'; content: string };
	type Step = { tool: string; input: string; ok: boolean };
	type Reply = { reply: string; steps: Step[]; receipts: string[] };

	let { onClose, onIntent }: { onClose: () => void; onIntent: (name: string) => void } = $props();
	let messages = $state<Msg[]>([]);
	let steps = $state<Step[][]>([]);
	let draft = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let log: HTMLElement | undefined = $state();

	const ERRORS: Record<string, string> = {
		ai_unavailable: 'avenMAIA is not connected in this environment (she runs on live).',
		unverified_answer: 'An answer failed verification, so nothing was done.'
	};

	/** Intent names an execute step touched, for the chips. */
	const intentsIn = (s: Step) => [...new Set(s.input.match(/I-\d+/g) ?? [])];
	const opsIn = (s: Step) => [
		...new Set([...s.input.matchAll(/"op":"([\w.]+)"/g)].map((m) => m[1]))
	];

	async function send() {
		const text = draft.trim();
		if (!text || busy) return;
		messages = [...messages, { role: 'user', content: text }];
		steps = [...steps, []];
		draft = '';
		busy = true;
		error = null;
		try {
			const r = await op<Reply>('maia.chat', { messages });
			messages = [...messages, { role: 'assistant', content: r.reply }];
			steps = [...steps.slice(0, -1), r.steps, []];
		} catch (e) {
			const code = e instanceof ApiError ? e.code.split(':')[0] : '';
			error = ERRORS[code] ?? (e instanceof Error ? e.message : String(e));
		} finally {
			busy = false;
			queueMicrotask(() => log?.scrollTo({ top: log.scrollHeight }));
		}
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
		if (e.key === 'Escape') onClose();
	}
</script>

<div class="backdrop" role="presentation" onclick={onClose}></div>
<div class="chat" role="dialog" aria-label="avenMAIA" aria-modal="true" tabindex="-1">
	<header>
		<strong>avenMAIA</strong>
		<span class="eyebrow">orchestrates intents</span>
		<button class="close" aria-label="Close" onclick={onClose}>Close</button>
	</header>
	<div class="log" bind:this={log}>
		{#if messages.length === 0}
			<p class="hint">
				Tell avenMAIA what you want: a new idea, a definition, or which intent to delegate.
			</p>
		{/if}
		{#each messages as m, i (i)}
			<p class="msg {m.role}">{m.content}</p>
			{#if m.role === 'assistant' && steps[Math.floor(i / 2)]?.length}
				<div class="steps">
					{#each steps[Math.floor(i / 2)] as s, j (j)}
						<span class="chip" class:failed={!s.ok}>
							{s.tool}{opsIn(s).length ? `: ${opsIn(s).join(', ')}` : ''}
						</span>
						{#each intentsIn(s) as name (name)}
							<button class="chip link" onclick={() => onIntent(name)}>{name}</button>
						{/each}
					{/each}
				</div>
			{/if}
		{/each}
		{#if busy}<p class="msg assistant thinking">Thinking…</p>{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
	</div>
	<form onsubmit={(e) => (e.preventDefault(), send())}>
		<textarea
			bind:value={draft}
			onkeydown={onKey}
			rows="2"
			placeholder="Message avenMAIA"
			aria-label="Message avenMAIA"></textarea>
		<button type="submit" disabled={busy || !draft.trim()}>Send</button>
	</form>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: color-mix(in srgb, var(--ink) 25%, transparent);
		z-index: 50;
	}
	.chat {
		position: fixed;
		left: 50%;
		bottom: 6.5rem;
		transform: translateX(-50%);
		width: min(36rem, calc(100vw - 2rem));
		max-height: min(70vh, 40rem);
		display: flex;
		flex-direction: column;
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		z-index: 51;
	}
	header {
		display: flex;
		align-items: baseline;
		gap: 0.6rem;
		padding: 0.8rem 1rem 0.5rem;
	}
	.close {
		margin-left: auto;
	}
	.log {
		flex: 1;
		overflow-y: auto;
		padding: 0 1rem;
	}
	.hint {
		color: var(--muted);
	}
	.msg {
		white-space: pre-wrap;
		margin: 0.5rem 0;
		padding: 0.55rem 0.8rem;
		border-radius: var(--radius-sm);
	}
	.msg.user {
		background: var(--card-2);
		margin-left: 3rem;
	}
	.msg.assistant {
		background: color-mix(in srgb, var(--navy) 8%, transparent);
		margin-right: 3rem;
	}
	.thinking {
		color: var(--muted);
	}
	.steps {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin: -0.2rem 3rem 0.5rem 0;
	}
	.chip {
		font-size: 0.75rem;
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		background: var(--card-2);
		color: var(--muted);
		border: 0;
	}
	.chip.link {
		cursor: pointer;
		color: var(--navy);
	}
	.chip.failed {
		color: var(--red);
	}
	form {
		display: flex;
		gap: 0.5rem;
		padding: 0.8rem 1rem 1rem;
	}
	textarea {
		flex: 1;
		resize: none;
		font: inherit;
		padding: 0.5rem 0.7rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line);
		background: var(--bg);
		color: var(--text);
	}
	.error {
		color: var(--red);
	}
</style>
