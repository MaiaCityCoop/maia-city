<script lang="ts">
	import { errorText } from './error-text';
	import { api } from './api';

	let busy = $state(false);
	let result = $state<{ name: string; bytes: number; url: string } | null>(null);
	let error = $state<string | null>(null);

	async function upload(file: File) {
		busy = true;
		error = null;
		result = null;
		try {
			const body = new FormData();
			body.set('file', file);
			const res = await api('/api/storage/test-upload', { method: 'POST', body });
			const data = await res.json();
			if (!res.ok) throw new Error(data.error ?? `upload failed (${res.status})`);
			result = { name: file.name, bytes: data.bytes, url: data.url };
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="test-upload">
	<label class="button" class:busy>
		{busy ? 'Uploading…' : 'Test upload'}
		<input
			type="file"
			disabled={busy}
			onchange={(e) => {
				const f = e.currentTarget.files?.[0];
				e.currentTarget.value = '';
				if (f) upload(f);
			}}
		/>
	</label>
	{#if result}
		<span class="ok">
			Stored {result.name} ({result.bytes} bytes) ·
			<a href={result.url} target="_blank" rel="noopener">download (60 s)</a>
		</span>
	{/if}
	{#if error}<span class="error" role="alert">{error}</span>{/if}
</div>

<style>
	.test-upload {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		margin-bottom: 1rem;
		font-size: 0.85rem;
	}
	.button {
		border: 1px solid var(--line);
		background: var(--card-2);
		border-radius: 6px;
		padding: 0.3rem 0.7rem;
		cursor: pointer;
	}
	.busy {
		opacity: 0.6;
	}
	input {
		display: none;
	}
	.ok {
		color: var(--green);
	}
	.ok a {
		color: var(--navy);
	}
	.error {
		color: var(--red);
	}
</style>
