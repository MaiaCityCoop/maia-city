<script lang="ts">
	// I-377: the Account section's rows of the profile page (Profile.svelte): your name, renamed in
	// its row, and your email. The rows' look is the page's (.rows, .row in Profile.svelte).
	import { authClient, refreshToken } from './api';
	import EmailLevel from './EmailLevel.svelte';
	import { must, realEmail, type Account } from './profile-load';
	import RenameField from './RenameField.svelte';

	let {
		account,
		busy,
		onChanged,
		reload
	}: { account: Account; busy: boolean; onChanged: () => void; reload: () => Promise<void> } =
		$props();

	let editing = $state(false);
	let addingEmail = $state(false);

	async function rename(name: string) {
		await must(authClient.updateUser({ name }));
		editing = false;
		// The next token carries the new name, so the account menu shows it too.
		refreshToken();
		onChanged();
		await reload();
	}
</script>

<ul class="rows card">
	<li class="row">
		{#if editing}
			<RenameField
				id="profile-rename"
				label="Your name"
				value={account.name}
				onSave={rename}
				onCancel={() => (editing = false)}
			/>
		{:else}
			<span class="what"><span class="label">Name</span><strong>{account.name}</strong></span>
			<button
				type="button"
				aria-label="Change name"
				onclick={() => (editing = true)}
				disabled={busy}
			>
				Change
			</button>
		{/if}
	</li>
	<li class="row">
		<span class="what">
			<span class="label">Email</span>
			{#if realEmail(account)}
				<strong>
					{realEmail(account)}
					<span class="tag text-xs">
						{account.emailVerified ? 'verified' : 'not verified'}
					</span>
				</strong>
			{:else}
				<span class="hint text-sm">
					No email yet. Your passkey is your key; an email lets us reach you.
				</span>
			{/if}
		</span>
		{#if !addingEmail}
			<button
				type="button"
				aria-label={realEmail(account) ? 'Change email' : 'Add email'}
				onclick={() => (addingEmail = true)}
				disabled={busy}
			>
				{realEmail(account) ? 'Change' : 'Add'}
			</button>
		{/if}
	</li>
	{#if addingEmail}
		<li class="row stack">
			<EmailLevel
				onVerified={() => {
					addingEmail = false;
					onChanged();
					reload();
				}}
			/>
			<button type="button" onclick={() => (addingEmail = false)}>Cancel</button>
		</li>
	{/if}
</ul>
