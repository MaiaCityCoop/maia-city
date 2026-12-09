<script lang="ts">
	import { errorText } from './error-text';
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
	aria-pressed={phase === 'recording'}
	aria-label={phase === 'recording' ? 'Stop and send the voice message' : 'Record a voice message'}
	title={phase === 'recording' ? 'Stop and send' : 'Speak instead of typing'}
	onclick={() => (phase === 'recording' ? stop() : start())}
>
	<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
		{#if phase === 'recording'}
			<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
		{:else}
			<path
				d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-7 9a7 7 0 0 0 14 0M12 19v3"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
			/>
		{/if}
	</svg>
	<span>
		{phase === 'recording' ? `${seconds} s` : phase === 'transcribing' ? 'Transcribing' : 'Voice'}
	</span>
</button>
{#if error}<p class="voice-error" role="alert">{error}</p>{/if}

<style>
	.voice {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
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
