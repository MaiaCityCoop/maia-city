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
	import { changeLine } from './maia-calls.ts';
	import ChatSteps from './ChatSteps.svelte';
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
	let field: HTMLTextAreaElement | undefined = $state();
	/** I-283: the composer is one row until there is something in it. */
	const open = $derived(draft !== '' || attached.length > 0);
	/** The field grows with its lines; its max-height caps it, then it scrolls. */
	$effect(() => {
		void draft;
		if (!field) return;
		field.style.height = 'auto';
		field.style.height = `${field.scrollHeight}px`;
	});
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

	/** On a phone (a coarse pointer) return is a new line and the send button sends. */
	const touch = () => matchMedia('(pointer: coarse)').matches;
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey && !touch()) {
			e.preventDefault();
			send();
		}
		if (e.key === 'Escape') onClose();
	}
</script>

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
				<ChatSteps steps={m.steps} {onIntent} />
			{/if}
			<!-- I-55: what changed is read from the ops that ran, not from her words. -->
			{@const changed = m.role === 'assistant' ? changeLine(m.steps) : null}
			{#if changed}<p class="changed" class:none={changed.startsWith('Nothing')}>{changed}</p>{/if}
		{/each}
		{#if busy && liveSteps.length}
			<ChatSteps steps={liveSteps} {onIntent} />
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
	<!-- I-283: one composer, after the Claude app's (Samuel, 2026-12-10): idle, one pill row of
	     attach, the field and voice and send; with text or images it grows into a card, the images
	     at its top, the field across it, the buttons in a row below. The log scrolls above it. -->
	<form class="composer" class:open onsubmit={(e) => (e.preventDefault(), send())}>
		<ChatImages bind:images={attached} removable />
		<textarea
			bind:this={field}
			bind:value={draft}
			onkeydown={onKey}
			onpaste={(e) => e.clipboardData?.files.length && attach(e.clipboardData.files)}
			rows="1"
			placeholder="Message avenMAIA"
			aria-label="Message avenMAIA"></textarea>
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
		<button
			type="button"
			class="tool add"
			aria-label="Attach image"
			disabled={busy || full}
			onclick={() => picker?.click()}
		>
			<Icon name="plus" size={20} />
		</button>
		<!-- I-39: speech becomes the prompt, sent the same way as typed text. -->
		<VoiceInput disabled={busy} onTranscript={(text) => ((draft = text), send())} />
		<button type="submit" class="tool send" aria-label="Send" disabled={busy || !draft.trim()}>
			<Icon name="arrow-up" size={20} />
		</button>
	</form>
	<!-- I-235: no header; the chat is closed by the one close tab, a half circle at its bottom centre.
	     I-283: the card's own, a bulge of its outline in its colour, not a dark control. -->
	<button class="close-tab down" aria-label="Close" onclick={onClose}>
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
		/* I-235: a little larger than 36rem x 40rem. I-283: its lowest edge, the close tab's, keeps the
		   bar's own gap (0.5rem) above the pill, which stands 0.5rem plus its height off the bottom;
		   the tab is half the pill's height. */
		bottom: calc(var(--pill-safe) + 1rem + var(--pill-height) * 1.5);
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
		background: var(--card);
		color: var(--navy);
		box-shadow: var(--shadow);
		/* its shadow is cut where it joins the card, so the two read as one outline */
		clip-path: inset(0 -2rem -2rem -2rem);
	}
	.log {
		flex: 1;
		min-height: 0;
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
	.streaming.unverified {
		opacity: 0.7;
	}
	.badge {
		display: block;
		margin-top: 0.3rem;
		color: var(--muted);
		font-size: 0.75rem;
	}
	/* I-283: one rounded container on the card's raised surface; the log above it may shrink, it may not. */
	.composer {
		flex: none;
		display: grid;
		grid-template-columns: auto 1fr auto auto;
		grid-template-areas: 'add field voice send';
		align-items: end;
		gap: 0.15rem;
		margin: 0.6rem 0.75rem 0.75rem;
		padding: 0.2rem;
		border: 1px solid var(--line);
		border-radius: 1.5rem;
		background: var(--card-2);
	}
	.composer:focus-within {
		border-color: var(--navy);
	}
	.composer.open {
		grid-template-areas:
			'images images images images'
			'field field field field'
			'add . voice send';
	}
	.composer :global(.images) {
		grid-area: images;
		padding: 0.4rem 0.4rem 0;
	}
	.composer :global(.voice) {
		grid-area: voice;
	}
	.composer :global(.voice-error) {
		grid-column: 1 / -1;
		padding: 0 0.6rem 0.4rem;
	}
	textarea {
		grid-area: field;
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		max-height: 10rem;
		overflow-y: auto;
		resize: none;
		font: inherit;
		line-height: 1.4;
		padding: 0.65rem 0.4rem;
		border: 0;
		outline: none;
		background: transparent;
		color: var(--text);
	}
	/* Round icon buttons, a 44 px tap target each. */
	.tool {
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		display: grid;
		place-items: center;
	}
	.add {
		grid-area: add;
		border-color: transparent;
		background: transparent;
		color: var(--navy);
	}
	.send {
		grid-area: send;
	}
	.error {
		color: var(--red);
	}
</style>
