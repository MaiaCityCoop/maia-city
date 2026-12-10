<script lang="ts">
	import { errorText } from './data.svelte';
	import Icon from './Icon.svelte';
	// Voice input for the avenMAIA chat (I-39). Press to record, press again to stop: the audio
	// goes to POST /api/voice/transcribe (the larger Qwen ASR on RedPill, receipt verified) and
	// the transcript is handed to the chat, which sends it as the admin's prompt like typed text.
	// A button, not an input field: G-5 stays as it is.
	import { api } from './api.ts';

	let {
		disabled = false,
		onTranscript
	}: { disabled?: boolean; onTranscript: (text: string) => void } = $props();

	/** About two minutes of speech; the server takes up to 10 MB. */
	const MAX_SECONDS = 120;
	const ERRORS: Record<string, string> = {
		ai_unavailable: 'Voice input is not connected in this environment (it runs on live).',
		unverified_answer: 'The transcript failed verification, so nothing was sent.',
		audio_too_large: 'That recording is too long; keep it under two minutes.',
		empty_audio: 'Nothing was recorded.'
	};

	let phase = $state<'idle' | 'recording' | 'transcribing'>('idle');
	let seconds = $state(0);
	let error = $state<string | null>(null);
	let recorder: MediaRecorder | undefined;
	let tick: ReturnType<typeof setInterval> | undefined;

	async function start() {
		error = null;
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch {
			error = 'The microphone is not available or was not allowed.';
			return;
		}
		const chunks: Blob[] = [];
		recorder = new MediaRecorder(stream);
		recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
		recorder.onstop = () => {
			stream.getTracks().forEach((t) => t.stop());
			void transcribe(new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }));
		};
		recorder.start();
		phase = 'recording';
		seconds = 0;
		tick = setInterval(() => ++seconds >= MAX_SECONDS && stop(), 1000);
	}

	function stop() {
		clearInterval(tick);
		if (recorder?.state === 'recording') recorder.stop();
	}

	async function transcribe(audio: Blob) {
		phase = 'transcribing';
		try {
			const res = await api('/api/voice/transcribe', {
				method: 'POST',
				headers: { 'content-type': audio.type.split(';')[0] || 'audio/webm' },
				body: audio
			});
			const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
			if (!res.ok)
				throw new Error(ERRORS[body.error ?? ''] ?? `Transcription failed (${res.status}).`);
			const text = body.text?.trim() ?? '';
			if (text) onTranscript(text);
			else error = 'No speech was recognised.';
		} catch (e) {
			error = errorText(e);
		} finally {
			phase = 'idle';
		}
	}

	$effect(() => () => {
		clearInterval(tick);
		if (recorder?.state === 'recording') recorder.stop();
	});
</script>

<button
	type="button"
	class="voice"
	class:recording={phase === 'recording'}
	disabled={(disabled && phase === 'idle') || phase === 'transcribing'}
	aria-busy={phase === 'transcribing'}
	aria-pressed={phase === 'recording'}
	aria-label={phase === 'recording' ? 'Stop and send the voice message' : 'Voice'}
	title={phase === 'recording' ? 'Stop and send' : 'Speak instead of typing'}
	onclick={() => (phase === 'recording' ? stop() : start())}
>
	<!-- I-283: an icon; while recording, the seconds beside it. -->
	<Icon name={phase === 'recording' ? 'recording' : 'mic'} size={20} />
	{#if phase === 'recording'}<span>{seconds} s</span>{/if}
</button>
{#if error}<p class="voice-error" role="alert">{error}</p>{/if}

<style>
	/* I-283: round, a 44 px tap target; wider only while it counts the seconds. */
	.voice {
		min-width: 2.75rem;
		height: 2.75rem;
		padding: 0 0.6rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		border-color: transparent;
		background: transparent;
		color: var(--navy);
	}
	.voice.recording {
		color: var(--red);
	}
	.voice-error {
		flex-basis: 100%;
		margin: 0;
		color: var(--red);
		font-size: 0.8rem;
	}
</style>
