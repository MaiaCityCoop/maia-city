<script lang="ts">
	// I-377: the Passkeys section's rows of the profile page (Profile.svelte): one row per key,
	// renamed in its row; the last key cannot be removed and the row says why.
	import { authClient } from './api';
	import { day } from './format';
	import { iso, must, type Account, type Key, type Part } from './profile-load';
	import RenameField from './RenameField.svelte';

	let {
		account,
		keys,
		busy,
		act,
		reload
	}: {
		account: Account;
		keys: Part<Key[]>;
		busy: boolean;
		/** The page's one action at a time (Profile.svelte): runs the step, then reloads. */
		act: (step: () => Promise<unknown>) => unknown;
		reload: () => Promise<void>;
	} = $props();

	let editing = $state<string | null>(null);
	const keyList = $derived(keys.ok ? keys.data : []);

	async function renameKey(id: string, name: string) {
		await must(authClient.passkey.updatePasskey({ id, name }));
		editing = null;
		await reload();
	}
	const addKey = () => act(() => must(authClient.passkey.addPasskey({ name: account.name })));
	const removeKey = (id: string) => act(() => must(authClient.passkey.deletePasskey({ id })));
</script>

<ul class="rows card">
	{#if !keys.ok}<li class="row"><p class="error" role="alert">{keys.error}</p></li>{/if}
	{#each keyList as key (key.id)}
		<li class="row">
			{#if editing === key.id}
				<RenameField
					id={`key-${key.id}`}
					label="Passkey name"
					value={key.name ?? ''}
					onSave={(name) => renameKey(key.id, name)}
					onCancel={() => (editing = null)}
				/>
			{:else}
				<span class="what">
					<strong>{key.name || 'Passkey'}</strong>
					<span class="hint text-sm">Added {day(iso(key.createdAt))}</span>
					{#if keyList.length < 2}
						<!-- The last passkey stays: without it nobody could sign in to this account. -->
						<span class="hint text-sm"> You need at least one passkey: add another first. </span>
					{/if}
				</span>
				<span class="actions">
					<button type="button" onclick={() => (editing = key.id)} disabled={busy}>Rename</button>
					<button
						type="button"
						onclick={() => removeKey(key.id)}
						disabled={busy || keyList.length < 2}
					>
						Remove
					</button>
				</span>
			{/if}
		</li>
	{/each}
	<li class="row end">
		<button type="button" class="primary" onclick={addKey} disabled={busy}>Add a passkey</button>
	</li>
</ul>
