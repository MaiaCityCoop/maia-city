<script lang="ts">
	// I-236: your own profile page (Samuel, 2026-12-09: "the actual profile page with profile's name
	// and account settings", every setting that exists). Reached from the account menu and at
	// /profile/. Everything here is Better Auth on the account system (live), which every
	// environment's browser already talks to: no op of ours in between. Admins manage other people
	// in Members; everyone manages themselves here. Typing happens only in RenameField (G-5).
	// I-314: each part loads on its own (loadProfile); a part Better Auth guards with a fresh session
	// (the session list, deleting) asks "Confirm it's you" in place instead of failing the page.
	import { onMount } from 'svelte';
	import { authClient, confirmWithPasskey, refreshToken } from './api';
	import EmailLevel from './EmailLevel.svelte';
	import { errorText } from './data.svelte';
	import {
		loadProfile,
		loadSessions,
		needsStepUp,
		STEP_UP_TEXT,
		type Account,
		type Key,
		type Part,
		type Result
	} from './profile-load';
	import RenameField from './RenameField.svelte';

	let { onChanged, onSignOut }: { onChanged: () => void; onSignOut: () => void } = $props();

	let account = $state<Account | null>(null);
	let keys = $state<Part<Key[]>>({ ok: true, data: [] });
	let sessions = $state<Part<number>>({ ok: true, data: 0 });
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let editing = $state<'name' | string | null>(null);
	let addingEmail = $state(false);
	let confirmDelete = $state(false);
	let deleteStepUp = $state(false);

	/** A placeholder address (a passkey-only account) is no email at all. */
	const realEmail = (a: Account) => (/@passkey\.invalid$/.test(a.email) ? null : a.email);
	const day = (d: Date | string) => new Date(d).toLocaleDateString();
	const keyList = $derived(keys.ok ? keys.data : []);

	async function must<T>(call: Promise<Result<T>>): Promise<T> {
		const res = await call;
		if (res.error) throw new Error(res.error.message ?? 'That did not work. Try again.');
		return res.data as T;
	}

	const calls = {
		getSession: () => authClient.getSession(),
		listUserPasskeys: () => authClient.passkey.listUserPasskeys(),
		listSessions: () => authClient.listSessions()
	};

	async function load() {
		loading = true;
		error = null;
		const p = await loadProfile(calls);
		loading = false;
		if (p.accountError) {
			error = p.accountError;
			return;
		}
		if (!p.account) return onSignOut();
		account = p.account;
		keys = p.keys;
		sessions = p.sessions;
	}

	/** The one step-up: a passkey sign-in renews the session, then only the asking part retries. */
	async function confirmThen(retry: () => Promise<unknown>) {
		if (!account) return;
		busy = true;
		error = null;
		try {
			await confirmWithPasskey(account.id);
			await retry();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	const confirmSessions = () => confirmThen(async () => (sessions = await loadSessions(calls)));

	/** One action at a time; its failure is shown, the page reloads what it shows after. */
	async function act(step: () => Promise<unknown>) {
		busy = true;
		error = null;
		try {
			await step();
			await load();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	async function rename(name: string) {
		await must(authClient.updateUser({ name }));
		editing = null;
		// The next token carries the new name, so the account menu shows it too.
		refreshToken();
		onChanged();
		await load();
	}

	async function renameKey(id: string, name: string) {
		await must(authClient.passkey.updatePasskey({ id, name }));
		editing = null;
		await load();
	}

	const addKey = () =>
		act(() => must(authClient.passkey.addPasskey({ name: account?.name ?? undefined })));
	const removeKey = (id: string) => act(() => must(authClient.passkey.deletePasskey({ id })));

	async function signOutEverywhere() {
		busy = true;
		try {
			await must(authClient.revokeSessions());
		} catch (e) {
			error = errorText(e);
			busy = false;
			return;
		}
		onSignOut();
	}

	async function deleteAccount() {
		busy = true;
		error = null;
		deleteStepUp = false;
		const res = await authClient.deleteUser({});
		busy = false;
		if (!res.error) return onSignOut();
		// Better Auth deletes only with a fresh session: ask for the passkey, then delete.
		if (needsStepUp(res.error)) deleteStepUp = true;
		else error = res.error.message ?? 'That did not work. Try again.';
	}

	onMount(load);
</script>

<section class="profile" aria-busy={loading}>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if loading && !account}
		<p role="status">Loading your account…</p>
	{:else if account}
		<article class="card" aria-labelledby="profile-name">
			<h2 id="profile-name">Name</h2>
			{#if editing === 'name'}
				<RenameField
					id="profile-rename"
					label="Your name"
					value={account.name}
					onSave={rename}
					onCancel={() => (editing = null)}
				/>
			{:else}
				<p class="value">{account.name}</p>
				<button onclick={() => (editing = 'name')} disabled={busy}>Change name</button>
			{/if}
		</article>

		<article class="card" aria-labelledby="profile-email">
			<h2 id="profile-email">Email</h2>
			{#if realEmail(account)}
				<p class="value">
					{realEmail(account)}
					<span class="tag">{account.emailVerified ? 'verified' : 'not verified'}</span>
				</p>
			{:else}
				<p class="hint">No email yet. Your passkey is your key; an email lets us reach you.</p>
			{/if}
			{#if addingEmail}
				<EmailLevel
					onVerified={() => {
						addingEmail = false;
						onChanged();
						load();
					}}
				/>
				<button onclick={() => (addingEmail = false)}>Cancel</button>
			{:else}
				<button onclick={() => (addingEmail = true)} disabled={busy}>
					{realEmail(account) ? 'Change email' : 'Add email'}
				</button>
			{/if}
		</article>

		<article class="card" aria-labelledby="profile-keys">
			<h2 id="profile-keys">Passkeys</h2>
			{#if !keys.ok}<p class="error" role="alert">{keys.error}</p>{/if}
			<ul class="keys">
				{#each keyList as key (key.id)}
					<li>
						{#if editing === key.id}
							<RenameField
								id={`key-${key.id}`}
								label="Passkey name"
								value={key.name ?? ''}
								onSave={(name) => renameKey(key.id, name)}
								onCancel={() => (editing = null)}
							/>
						{:else}
							<span class="key">
								<strong>{key.name || 'Passkey'}</strong>
								<span class="hint">added {day(key.createdAt)}</span>
							</span>
							<span class="actions">
								<button onclick={() => (editing = key.id)} disabled={busy}>Rename</button>
								<!-- The last passkey stays: without it nobody could sign in to this account. -->
								<button
									onclick={() => removeKey(key.id)}
									disabled={busy || keyList.length < 2}
									title={keyList.length < 2 ? 'Your only passkey: add another first' : undefined}
								>
									Remove
								</button>
							</span>
						{/if}
					</li>
				{/each}
			</ul>
			<button class="primary" onclick={addKey} disabled={busy}>Add a passkey</button>
		</article>

		<article class="card" aria-labelledby="profile-sessions">
			<h2 id="profile-sessions">Sessions</h2>
			{#if sessions.ok}
				<p class="value">
					Signed in on {sessions.data}
					{sessions.data === 1 ? 'device' : 'devices'}.
				</p>
			{:else if sessions.stepUp}
				<p class="hint">{sessions.error}</p>
				<button class="primary" onclick={confirmSessions} disabled={busy}>Confirm it's you</button>
			{:else}
				<p class="error" role="alert">{sessions.error}</p>
			{/if}
			<button onclick={signOutEverywhere} disabled={busy}>Sign out everywhere</button>
		</article>

		<article class="card danger" aria-labelledby="profile-delete">
			<h2 id="profile-delete">Delete account</h2>
			{#if confirmDelete}
				<p>
					This deletes your account, its passkeys and its sessions on Maia City for good. It cannot
					be undone.
				</p>
				{#if deleteStepUp}
					<p class="hint">{STEP_UP_TEXT.delete}</p>
					<button class="primary" onclick={() => confirmThen(deleteAccount)} disabled={busy}>
						Confirm it's you
					</button>
				{/if}
				<span class="actions">
					<button class="delete" onclick={deleteAccount} disabled={busy}>Delete my account</button>
					<button onclick={() => (confirmDelete = false)} disabled={busy}>Keep it</button>
				</span>
			{:else}
				<button onclick={() => (confirmDelete = true)} disabled={busy}>Delete account</button>
			{/if}
		</article>
	{/if}
</section>

<style>
	.profile {
		display: grid;
		gap: 1rem;
		max-width: 40rem;
		margin: 0 auto;
		padding: 0 1rem var(--bar-room);
	}
	.card {
		display: grid;
		gap: 0.6rem;
		justify-items: start;
		padding: 1.1rem 1.2rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	h2 {
		margin: 0;
		font-size: 1.2rem;
	}
	.value,
	.hint {
		margin: 0;
	}
	.hint {
		font-size: 0.85rem;
		color: var(--muted);
	}
	.tag {
		margin-left: 0.4rem;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.keys {
		display: grid;
		gap: 0.5rem;
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.keys li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
		padding-bottom: 0.5rem;
		border-bottom: 1px solid var(--line);
	}
	.key {
		display: grid;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.danger h2 {
		color: var(--red);
	}
	.delete {
		border-color: var(--red);
		color: var(--red);
	}
	.error {
		margin: 0;
		color: var(--red);
	}
</style>
