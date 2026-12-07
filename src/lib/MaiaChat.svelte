<script lang="ts">
	// Talk to avenMAIA (I-30). The one deliberate text input in the app (G-5 allows exactly this
	// file): everything she does goes through maia.chat, as you, marked as agent avenMAIA. Her
	// answer streams from POST /api/maia/stream as she writes it (I-38).
	import { api } from './api.ts';
	import { describeCall } from './maia-calls.ts';

	type Msg = { role: 'user' | 'assistant'; content: string };
	type Step = { tool: string; input: string; ok: boolean };
	type Reply = { reply: string; steps: Step[]; receipts: string[] };

	let { onClose, onIntent }: { onClose: () => void; onIntent: (name: string) => void } = $props();
	let messages = $state<Msg[]>([]);
	let steps = $state<Step[][]>([]);
	let draft = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	/** Her answer as it streams in, and the calls of this turn: running (ok undefined) or done. */
	let live = $state('');
	let liveSteps = $state<(Omit<Step, 'ok'> & { ok?: boolean })[]>([]);
	let log: HTMLElement | undefined = $state();
	/** Seconds since the question was sent, while avenMAIA works. */
	let waited = $state(0);
	$effect(() => {
		if (!busy) return;
		waited = 0;
		const tick = setInterval(() => (waited += 1), 1000);
		return () => clearInterval(tick);
	});

	const ERRORS: Record<string, string> = {
		ai_unavailable: 'avenMAIA is not connected in this environment (she runs on live).',
		unverified_answer: 'An answer failed verification, so nothing was done.'
	};

	/** Intent names an execute step touched, for the chips. */
	const intentsIn = (s: Step) => [...new Set(s.input.match(/I-\d+/g) ?? [])];
	/** The real ops a step runs, each with a short summary of its input. */
	const opsIn = (s: { tool: string; input: string }) => describeCall(s.tool, s.input);

	type Frame =
		| { type: 'text'; text: string }
		| { type: 'reset' }
		| { type: 'call'; call: { tool: string; input: string } }
		| { type: 'step'; step: Step }
		| { type: 'done'; reply: Reply }
		| { type: 'error'; code: string };

	const scroll = () => queueMicrotask(() => log?.scrollTo({ top: log.scrollHeight }));

	/** Reads the server-sent events of one turn; resolves with her verified reply. */
	async function stream(res: Response): Promise<Reply> {
		const reader = res.body!.getReader();
		const decoder = new TextDecoder();
		let buf = '';
		for (;;) {
			const { value, done } = await reader.read();
			if (done) throw new Error('The answer stopped before it was complete.');
			buf += decoder.decode(value, { stream: true });
			for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
				const frame = buf.slice(0, i);
				if (!frame.startsWith('data: ')) continue;
				const f = JSON.parse(frame.slice(6)) as Frame;
				if (f.type === 'done') return f.reply;
				if (f.type === 'error') throw new Error(ERRORS[f.code.split(':')[0]] ?? f.code);
				if (f.type === 'text') live += f.text;
				if (f.type === 'reset') live = '';
				if (f.type === 'call') liveSteps = [...liveSteps, f.call];
				if (f.type === 'step') {
					const i = liveSteps.findLastIndex((x) => x.ok === undefined);
					liveSteps = i < 0 ? [...liveSteps, f.step] : liveSteps.with(i, f.step);
				}
				scroll();
			}
		}
	}

	async function send() {
		const text = draft.trim();
		if (!text || busy) return;
		messages = [...messages, { role: 'user', content: text }];
		steps = [...steps, []];
		draft = '';
		busy = true;
		error = null;
		live = '';
		liveSteps = [];
		try {
			const res = await api('/api/maia/stream', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ messages })
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(ERRORS[body.error ?? ''] ?? `avenMAIA answered ${res.status}`);
			}
			const r = await stream(res);
			messages = [...messages, { role: 'assistant', content: r.reply }];
			steps = [...steps.slice(0, -1), r.steps, []];
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
			live = '';
			liveSteps = [];
			scroll();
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
						{#each opsIn(s) as c, k (k)}
							<span class="chip" class:failed={!s.ok} title={c.detail}>{c.op}</span>
						{/each}
						{#each intentsIn(s) as name (name)}
							<button class="chip link" onclick={() => onIntent(name)}>{name}</button>
						{/each}
					{/each}
				</div>
			{/if}
		{/each}
		{#if busy && liveSteps.length}
			<ol class="calls" aria-label="What avenMAIA runs" aria-live="polite">
				{#each liveSteps as s, j (j)}
					{#each opsIn(s) as c, k (k)}
						<li class:failed={s.ok === false} class:running={s.ok === undefined}>
							<code>{c.op}</code>
							{#if c.detail}<span class="detail">{c.detail}</span>{/if}
							<small>{s.ok === undefined ? 'running' : s.ok ? 'done' : 'failed'}</small>
						</li>
					{/each}
				{/each}
			</ol>
		{/if}
		{#if busy && live}
			<p class="msg assistant streaming" aria-live="polite">{live}</p>
		{:else if busy}
			<div class="msg assistant thinking" role="status" aria-live="polite">
				<svg class="spark" width="22" height="22" viewBox="0 0 40 40" aria-hidden="true">
					<path
						d="M20 3 23.2 16.8 37 20 23.2 23.2 20 37 16.8 23.2 3 20 16.8 16.8Z"
						fill="var(--amber)"
					/>
				</svg>
				<span>
					avenMAIA is thinking<span class="dots"><i>.</i><i>.</i><i>.</i></span>
					<small>
						{waited < 4
							? 'asking the attested model'
							: waited < 15
								? 'working on the board and verifying the answer'
								: 'still working, longer requests take up to a minute'} · {waited} s
					</small>
				</span>
			</div>
		{/if}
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
	.calls {
		list-style: none;
		margin: 0.4rem 3rem 0.4rem 0;
		padding: 0;
		font-size: 0.8rem;
	}
	.calls li {
		display: flex;
		gap: 0.5rem;
		align-items: baseline;
		padding: 0.15rem 0;
		color: var(--muted);
	}
	.calls code {
		color: var(--navy);
	}
	.calls .detail {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.calls small {
		margin-left: auto;
	}
	.calls li.running small {
		color: var(--amber);
	}
	.calls li.failed,
	.calls li.failed code {
		color: var(--red);
	}
	.streaming {
		opacity: 0.85;
	}
	.thinking {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		color: var(--navy);
	}
	.thinking small {
		display: block;
		color: var(--muted);
		font-size: 0.78rem;
	}
	.spark {
		flex: none;
		animation: spark 1.6s ease-in-out infinite;
	}
	@keyframes spark {
		0%,
		100% {
			transform: scale(0.85) rotate(0deg);
			opacity: 0.6;
		}
		50% {
			transform: scale(1.1) rotate(45deg);
			opacity: 1;
		}
	}
	.dots i {
		font-style: normal;
		animation: dot 1.2s infinite;
	}
	.dots i:nth-child(2) {
		animation-delay: 0.2s;
	}
	.dots i:nth-child(3) {
		animation-delay: 0.4s;
	}
	@keyframes dot {
		0%,
		80%,
		100% {
			opacity: 0.15;
		}
		40% {
			opacity: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.spark,
		.dots i {
			animation: none;
		}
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
