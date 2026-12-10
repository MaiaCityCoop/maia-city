<script lang="ts">
	import { chatError } from './maia-errors';
	import Icon from './Icon.svelte';
	import Logo from './Logo.svelte';
	// Talk to avenMAIA (I-30). The one deliberate text input in the app (G-5 allows exactly this
	// file): everything she does goes through maia.chat, as you, marked as agent avenMAIA.
	// Her work streams (I-33): steps as they start and end, text as she writes it, unverified
	// until its receipt checks out; the plain op is the fallback when the stream cannot open.
	import { ApiError, opStream } from './api.ts';
	import { op } from './intents.svelte.ts';
	import { changeLine, describeCall } from './maia-calls.ts';
	import { streamText, tidy } from './maia-stream.ts';
	import VoiceInput from './VoiceInput.svelte';
	import ChatImages from './ChatImages.svelte';
	import { addImages, MAX_IMAGES, type Attached } from './maia-images';

	/** ok is undefined while the step runs. */
	type Step = { tool: string; input: string; ok?: boolean; changed?: string[] };
	/** One message of the conversation kept on live (I-35), with her tool steps in summary. */
	type Msg = { role: 'user' | 'assistant'; content: string; steps?: Step[]; images?: Attached[] };
	type Reply = { reply: string; steps: Step[]; receipts: string[] };
	type History = { messages: Msg[] };

	let { onClose, onIntent }: { onClose: () => void; onIntent: (name: string) => void } = $props();
	let messages = $state<Msg[]>([]);
	/** The conversation is loaded from live when the chat opens (I-35). */
	let loading = $state(true);
	$effect(() => {
		op<History>('maia.history')
			.then((h) => (messages = h.messages))
			// no history yet (or not readable): the chat starts empty
			.catch(() => {})
			.finally(() => (loading = false));
	});
	let draft = $state('');
	/** I-232: images stored for the message being written, sent with it by hash. */
	let attached = $state<Attached[]>([]);
	let picker: HTMLInputElement | undefined = $state();
	const full = $derived(attached.length >= MAX_IMAGES);
	const attach = async (files: Iterable<File>) =>
		({ images: attached, error } = await addImages(attached, files));
	let busy = $state(false);
	let error = $state<string | null>(null);
	/** The answer being written: its text per model round, and which rounds are verified. */
	let rounds = $state<{ text: string; verified: boolean }[]>([]);
	let liveSteps = $state<Step[]>([]);
	const liveText = $derived(streamText(rounds));
	const unverified = $derived(rounds.some((r) => r.text && !r.verified));
	let log: HTMLElement | undefined = $state();
	/** I-235: one rule keeps the newest message in view. An effect runs after the DOM is updated, so
	 *  it scrolls to the real bottom, whatever grew the log: history, a message, a step, the stream. */
	$effect(() => {
		void [messages.length, liveText, liveSteps.length, busy, error, loading];
		log?.scrollTo({ top: log.scrollHeight });
	});
	/** Seconds since the question was sent, while avenMAIA works. */
	let waited = $state(0);
	$effect(() => {
		if (!busy) return;
		waited = 0;
		const tick = setInterval(() => (waited += 1), 1000);
		return () => clearInterval(tick);
	});

	/** Applies one streamed event to the answer being written. */
	function onEvent(event: string, d: Record<string, unknown>) {
		const round = Number(d.round ?? 0);
		const r = (rounds[round] ??= { text: '', verified: false });
		if (event === 'text-delta') r.text += String(d.text ?? '');
		if (event === 'verified') r.verified = true;
		if (event === 'withdrawn') r.text = '';
		if (event === 'step-started')
			liveSteps = [...liveSteps, { tool: String(d.tool), input: String(d.input ?? '') }];
		if (event === 'step-done') {
			const i = liveSteps.findLastIndex((s) => s.tool === d.tool && s.ok === undefined);
			if (i >= 0) liveSteps[i] = { ...liveSteps[i], ok: d.ok === true };
		}
	}

	/** Streams the answer; falls back to the plain op only if the stream never opened. */
	async function ask(text: string, sent: Attached[]): Promise<Reply> {
		const images = sent.map((i) => i.hash);
		const input = images.length ? { message: text, images } : { message: text };
		try {
			return await opStream<Reply>('maia.chat', input, onEvent);
		} catch (e) {
			if (!(e instanceof ApiError) || e.code !== 'stream_unavailable') throw e;
			return op<Reply>('maia.chat', input);
		}
	}

	/** Intent names an execute step touched, for the chips. */
	const intentsIn = (s: Step) => [...new Set(s.input.match(/I-\d+/g) ?? [])];
	/** The real ops a step runs, with a short summary of each input (from I-38). */
	const opsIn = (s: Step) => describeCall(s.tool, s.input);

	async function send() {
		const text = draft.trim();
		if (!text || busy) return;
		const images = attached;
		messages = [...messages, { role: 'user', content: text, images }];
		draft = '';
		attached = [];
		busy = true;
		error = null;
		rounds = [];
		liveSteps = [];
		try {
			const r = await ask(text, images);
			messages = [...messages, { role: 'assistant', content: r.reply, steps: r.steps }];
		} catch (e) {
			const said = chatError(e instanceof ApiError ? e.code.split(':')[0] : '');
			error = said.text;
			// I-121: the message goes back into the field, ready to send again.
			if (said.keep) {
				messages = messages.slice(0, -1);
				draft = text;
				attached = images;
			}
		} finally {
			busy = false;
			rounds = [];
			liveSteps = [];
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

{#snippet chips(list: Step[])}
	<div class="steps">
		{#each list as s, j (j)}
			{#each opsIn(s) as c, k (k)}
				<span
					class="chip"
					class:failed={s.ok === false}
					class:running={s.ok === undefined}
					title={c.detail}
				>
					{c.op}{#if s.ok === undefined && c.detail}<small>{c.detail}</small>{/if}
				</span>
			{/each}
			{#each intentsIn(s) as name (name)}
				<button class="chip link" onclick={() => onIntent(name)}>{name}</button>
			{/each}
		{/each}
	</div>
{/snippet}

<div class="backdrop" role="presentation" onclick={onClose}></div>
<div class="chat" role="dialog" aria-label="avenMAIA" aria-modal="true" tabindex="-1">
	<div class="log" bind:this={log}>
		{#if loading}
			<p class="hint">Loading your conversation with avenMAIA.</p>
		{:else if messages.length === 0}
			<p class="hint">
				Tell avenMAIA what you want: a new idea, a definition, or which intent to delegate.
			</p>
		{/if}
		{#each messages as m, i (i)}
			<p class="msg {m.role}">{tidy(m.content)}</p>
			{#if m.images?.length}<ChatImages images={m.images} />{/if}
			{#if m.steps?.length}
				{@render chips(m.steps)}
			{/if}
			<!-- I-55: what changed is read from the ops that ran, not from her words. -->
			{@const changed = m.role === 'assistant' ? changeLine(m.steps) : null}
			{#if changed}<p class="changed" class:none={changed.startsWith('Nothing')}>{changed}</p>{/if}
		{/each}
		{#if busy && liveSteps.length}
			{@render chips(liveSteps)}
		{/if}
		{#if busy && liveText}
			<!-- One line on purpose: the bubble keeps white-space, so a line break would show as a gap. -->
			<!-- prettier-ignore -->
			<p class="msg assistant streaming" class:unverified>{liveText}{#if unverified}<small class="badge">unverified, checking the receipt</small>{/if}</p>
		{/if}
		{#if busy}
			<div class="msg assistant thinking" role="status" aria-live="polite">
				<Logo size={22} class="spark" />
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
	<ChatImages bind:images={attached} removable />
	<form onsubmit={(e) => (e.preventDefault(), send())}>
		<textarea
			bind:value={draft}
			onkeydown={onKey}
			onpaste={(e) => e.clipboardData?.files.length && attach(e.clipboardData.files)}
			rows="2"
			placeholder="Message avenMAIA"
			aria-label="Message avenMAIA"></textarea>
		<button type="submit" disabled={busy || !draft.trim()}>Send</button>
		<!-- I-232: images go with the message (pasted ones too), stored first with blob.put. -->
		<input
			bind:this={picker}
			type="file"
			accept="image/png,image/jpeg,image/webp,image/gif"
			multiple
			hidden
			aria-label="Attach images"
			onchange={(e) => (attach(e.currentTarget.files ?? []), (e.currentTarget.value = ''))}
		/>
		<button type="button" disabled={busy || full} onclick={() => picker?.click()}>Image</button>
		<!-- I-39: speech becomes the prompt, sent the same way as typed text. -->
		<VoiceInput disabled={busy} onTranscript={(text) => ((draft = text), send())} />
	</form>
	<!-- I-235: no header; the chat is closed by the one close tab, a half circle at its bottom centre. -->
	<button class="control close-tab down" aria-label="Close" onclick={onClose}>
		<Icon name="x" size={16} />
	</button>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: color-mix(in srgb, var(--ink) 25%, transparent);
		z-index: var(--z-modal);
	}
	.chat {
		position: fixed;
		left: 50%;
		/* I-235: lower, its close tab just clear of the pill's star; a little larger than 36rem x 40rem. */
		bottom: calc(var(--pill-safe) + 5.25rem);
		transform: translateX(-50%);
		width: min(40rem, calc(100vw - 2rem));
		max-height: min(76vh, 44rem);
		display: flex;
		flex-direction: column;
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		z-index: var(--z-modal-top);
	}
	/* Slides up from the bar; the tab moves with it. */
	.chat {
		animation: rise 0.22s ease-out;
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translate(-50%, 1.5rem);
		}
	}
	.close-tab {
		position: absolute;
		top: 100%;
		left: 50%;
		transform: translateX(-50%);
	}
	.log {
		flex: 1;
		overflow-y: auto;
		padding: 0.8rem 1rem 0;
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
	:global(.spark) {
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
		.chat,
		:global(.spark),
		.dots i {
			animation: none;
		}
	}
	.changed {
		margin: -0.2rem 3rem 0.6rem 0;
		font-size: 0.75rem;
		color: var(--green);
	}
	.changed.none {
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
	.chip small {
		margin-left: 0.35rem;
		opacity: 0.8;
	}
	.chip.running {
		color: var(--navy);
		outline: 1px dashed currentColor;
	}
	.streaming.unverified {
		opacity: 0.7;
	}
	.badge {
		display: block;
		margin-top: 0.3rem;
		color: var(--muted);
		font-size: 0.75rem;
	}
	form {
		display: flex;
		flex-wrap: wrap;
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
