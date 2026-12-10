<script lang="ts">
	import { errorText } from './data.svelte';
	// I-236: the one place on the profile page where a person types: a name, for themselves or for
	// one of their passkeys. G-5 names this file (Samuel, 2026-12-09: rename on the profile page).

	let {
		id,
		label,
		value,
		max = 40,
		onSave,
		onCancel
	}: {
		id: string;
		label: string;
		value: string;
		max?: number;
		onSave: (name: string) => Promise<void>;
		onCancel: () => void;
	} = $props();

	// The field starts from the current name and is the person's from then on.
	let name = $state((() => value)());
	let busy = $state(false);
	let error = $state<string | null>(null);

	async function save() {
		busy = true;
		error = null;
		try {
			await onSave(name.trim());
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<form
	class="rename"
	onsubmit={(e) => {
		e.preventDefault();
		save();
	}}
>
	<label for={id}>{label}</label>
	<input {id} bind:value={name} required maxlength={max} autocomplete="off" />
	<span class="actions">
		<button type="submit" disabled={busy || !name.trim() || name.trim() === value}>Save</button>
		<button type="button" onclick={onCancel} disabled={busy}>Cancel</button>
	</span>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
</form>

<style>
	.rename {
		display: grid;
		gap: 0.5rem;
		margin: 0.4rem 0;
	}
	label {
		font-size: 0.8rem;
		color: var(--muted);
	}
	.actions {
		display: flex;
		gap: 0.5rem;
	}
	.error {
		margin: 0;
		color: var(--red);
	}
</style>
