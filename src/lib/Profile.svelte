<script lang="ts">
	// I-236: your own profile page, reached from the account menu and at /profile/. Everything here
	// is Better Auth on the account system (live), which every environment's browser already talks
	// to: no op of ours in between. Admins manage other people in Members; everyone manages
	// themselves here. Typing happens only in RenameField (G-5).
	// I-314: each part loads on its own (loadProfile); a part Better Auth guards with a fresh session
	// (the session list, deleting) asks "Confirm it's you" in place instead of failing the page.
	// I-377: a settings page (Samuel, 2026-12-10: "like GitHub, Linear or iOS Settings"): an account
	// header, sections of one-row settings with their index in the left aside, one row per signed-in
	// device, and the danger zone last.
	import { onMount } from 'svelte';
	import { authClient, confirmWithPasskey, type Role } from './api';
	import { action } from './data.svelte';
	import { ago, day } from './format';
	import {
		iso,
		loadProfile,
		loadSessions,
		realEmail,
		needsStepUp,
		STEP_UP_TEXT,
		type Account,
		type Device,
		type Key,
		type Part,
		type Result
	} from './profile-load';
	import ProfileAccount from './ProfileAccount.svelte';
	import ProfileKeys from './ProfileKeys.svelte';
	import { shell, useShell } from './shell/slots.svelte';

	let { role, onChanged, onSignOut }: { role: Role; onChanged: () => void; onSignOut: () => void } =
		$props();

	let account = $state<Account | null>(null);
	let keys = $state<Part<Key[]>>({ ok: true, data: [] });
	let sessions = $state<Part<Device[]>>({ ok: true, data: [] });
	let current = $state<string | null>(null);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	// I-329: every change on the page is one action (data.svelte.ts), one at a time: busy while it
	// runs, its failure shown.
	const change = action((step: () => Promise<unknown>) => step());
	const busy = $derived(change.busy);
	const error = $derived(change.error ?? loadError);
	let confirmDelete = $state(false);
	let deleteStepUp = $state(false);

	const SECTIONS = [
		['account', 'Account'],
		['passkeys', 'Passkeys'],
		['sessions', 'Sessions'],
		['danger', 'Danger zone']
	] as const;
	function jump(id: string) {
		document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		shell.drawer = null;
	}
	useShell(() => ({ left: index }));

	const initial = $derived((account?.name.trim()[0] ?? '?').toUpperCase());
	const others = $derived(sessions.ok ? sessions.data.filter((d) => !d.current) : []);

	const calls = {
		getSession: () => authClient.getSession(),
		listUserPasskeys: () => authClient.passkey.listUserPasskeys(),
		listSessions: () => authClient.listSessions()
	};

	async function load() {
		loading = true;
		loadError = null;
		const p = await loadProfile(calls);
		loading = false;
		if (p.accountError) {
			loadError = p.accountError;
			return;
		}
		if (!p.account) return onSignOut();
		account = p.account;
		current = p.currentSession;
		keys = p.keys;
		sessions = p.sessions;
	}

	/** The one step-up: a passkey sign-in renews the session, then only the asking part retries. */
	const confirmThen = (retry: () => Promise<unknown>) =>
		change.run(async () => {
			if (!account) return;
			await confirmWithPasskey(account.id);
			await retry();
		});

	const reloadSessions = async () => (sessions = await loadSessions(calls, current));
	const confirmSessions = () => confirmThen(reloadSessions);

	/** One action at a time; its failure is shown, the page reloads what it shows after. */
	const act = (step: () => Promise<unknown>) =>
		change.run(async () => {
			await step();
			await load();
		});

	/** Signing other devices out never signs this one out; a stale session asks for the passkey. */
	const signOutOthers = (revoke: () => Promise<Result<unknown>>) =>
		change.run(async () => {
			const res = await revoke();
			if (res.error && needsStepUp(res.error))
				sessions = { ok: false, stepUp: true, error: STEP_UP_TEXT.sessions };
			else if (res.error) throw new Error(res.error.message ?? 'That did not work. Try again.');
			else await reloadSessions();
		});
	const signOutDevice = (token: string) => signOutOthers(() => authClient.revokeSession({ token }));
	const signOutAllOthers = () => signOutOthers(() => authClient.revokeOtherSessions());

	async function remove() {
		deleteStepUp = false;
		const res = await authClient.deleteUser({});
		if (!res.error) return onSignOut();
		// Better Auth deletes only with a fresh session: ask for the passkey, then delete.
		if (needsStepUp(res.error)) deleteStepUp = true;
		else throw new Error(res.error.message ?? 'That did not work. Try again.');
	}
	const deleteAccount = () => change.run(remove);

	onMount(load);
</script>

{#snippet index()}
	<nav class="index" aria-label="Profile sections">
		{#each SECTIONS as [id, label] (id)}
			<button type="button" class="plain" onclick={() => jump(id)}>{label}</button>
		{/each}
	</nav>
{/snippet}

{#snippet about(id: string, title: string, line: string)}
	<div class="about">
		<h2 class="text-lg" id={`${id}-title`}>{title}</h2>
		<p class="hint text-sm">{line}</p>
	</div>
{/snippet}

<div class="profile" aria-busy={loading}>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if loading && !account}
		<p role="status">Loading your account…</p>
	{:else if account}
		<header class="who card">
			<span class="hex text-xl" aria-hidden="true">{initial}</span>
			<div class="whoami">
				<p class="text-xl name">{account.name}</p>
				<p class="hint">{realEmail(account) ?? 'No email yet'}</p>
				<p class="hint text-sm">
					<span class={`role ${role}`}>{role}</span>
					{#if account.createdAt}· Member since {day(iso(account.createdAt))}{/if}
				</p>
			</div>
		</header>

		<section id="account" class="group" aria-labelledby="account-title">
			{@render about('account', 'Account', 'Your name, and the address we reach you at.')}
			<ProfileAccount {account} {busy} {onChanged} reload={load} />
		</section>

		<section id="passkeys" class="group" aria-labelledby="passkeys-title">
			{@render about('passkeys', 'Passkeys', 'The devices that sign you in. No password exists.')}
			<ProfileKeys {account} {keys} {busy} {act} reload={load} />
		</section>

		<section id="sessions" class="group" aria-labelledby="sessions-title">
			{@render about(
				'sessions',
				'Sessions',
				'Every browser you are signed in on, and the environment it signed in to. Agents hold their own tokens; the window that approved one shows here.'
			)}
			<ul class="rows card">
				{#if sessions.ok}
					{#each sessions.data as d (d.id)}
						<li class="row">
							<span class="what">
								<strong>
									{d.browser} on {d.system}
									{#if d.current}<span class="tag here text-xs">This device</span>{/if}
								</strong>
								<span class="hint text-sm">
									{d.env}{#if d.signedIn}&nbsp;· signed in {day(
											d.signedIn
										)}{/if}{#if d.lastActive}&nbsp;· active {ago(d.lastActive)} ago{/if}
								</span>
							</span>
							{#if !d.current}
								<button type="button"
									aria-label={`Sign out ${d.browser} on ${d.system}`}
									onclick={() => signOutDevice(d.token)}
									disabled={busy}
								>
									Sign out
								</button>
							{/if}
						</li>
					{/each}
					<li class="row end">
						<button type="button" onclick={signOutAllOthers} disabled={busy || others.length === 0}>
							Sign out of all other devices
						</button>
					</li>
				{:else if sessions.stepUp}
					<li class="row">
						<span class="hint text-sm">{sessions.error}</span>
						<button type="button" class="primary" onclick={confirmSessions} disabled={busy}>
							Confirm it's you
						</button>
					</li>
				{:else}
					<li class="row"><p class="error" role="alert">{sessions.error}</p></li>
				{/if}
			</ul>
		</section>

		<section id="danger" class="group" aria-labelledby="danger-title">
			{@render about('danger', 'Danger zone', 'What cannot be undone.')}
			<ul class="rows card danger">
				<li class="row" class:stack={confirmDelete}>
					<span class="what">
						<strong>Delete account</strong>
						<span class="hint text-sm">
							This deletes your account, its passkeys and its sessions on Maia City for good.
						</span>
					</span>
					{#if confirmDelete}
						{#if deleteStepUp}
							<p class="hint text-sm">{STEP_UP_TEXT.delete}</p>
							<button type="button" class="primary" onclick={() => confirmThen(remove)} disabled={busy}>
								Confirm it's you
							</button>
						{/if}
						<span class="actions">
							<button type="button" class="delete" onclick={deleteAccount} disabled={busy}>
								Delete my account
							</button>
							<button type="button" onclick={() => (confirmDelete = false)} disabled={busy}>Keep it</button>
						</span>
					{:else}
						<button type="button" class="delete" onclick={() => (confirmDelete = true)} disabled={busy}>
							Delete account
						</button>
					{/if}
				</li>
			</ul>
		</section>
	{/if}
</div>

<style>
	.profile {
		display: grid;
		gap: 2rem;
		width: 100%;
		max-width: 60rem;
		margin: 0 auto;
		box-sizing: border-box;
		/* The rows of every section (ProfileAccount, ProfileKeys too) share these rules.
		   Nothing under the nav pill: the shell's bottom room, and a little air. */
		padding-bottom: var(--bar-room);
	}
	.profile :global(p) {
		margin: 0;
	}
	.profile :global(.hint) {
		color: var(--muted);
	}
	.who {
		display: flex;
		align-items: center;
		gap: 1.1rem;
		padding: 1.2rem 1.4rem;
	}
	/* The nav pill's hexagon, larger. */
	.hex {
		display: grid;
		place-items: center;
		flex: none;
		width: 4rem;
		height: 3.6rem;
		background: var(--amber);
		color: var(--navy);
		font-weight: 700;
		clip-path: polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0% 50%);
	}
	.whoami {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: 700;
	}
	.role {
		text-transform: capitalize;
	}
	.group {
		display: grid;
		gap: 0.6rem;
		scroll-margin-top: 5rem;
	}
	h2 {
		margin: 0;
	}
	.about {
		display: grid;
		gap: 0.25rem;
		align-content: start;
	}
	.profile :global(.rows) {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.profile :global(.row) {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.6rem 1rem;
		padding: 0.85rem 1.1rem;
	}
	.profile :global(.row + .row) {
		border-top: 1px solid var(--line);
	}
	.profile :global(.row.stack) {
		display: grid;
		justify-items: start;
	}
	.profile :global(.row.end) {
		justify-content: flex-end;
	}
	.profile :global(.what) {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.profile :global(.label) {
		color: var(--muted);
	}
	.profile :global(.tag) {
		margin-left: 0.4rem;
		color: var(--muted);
		font-weight: 400;
	}
	.here {
		color: var(--navy);
		font-weight: 700;
	}
	.profile :global(.actions) {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.danger {
		outline: 1px solid var(--red);
	}
	#danger h2,
	.profile :global(.delete) {
		color: var(--red);
	}
	.profile :global(.delete) {
		border-color: var(--red);
	}
	.index {
		display: grid;
		gap: 0.25rem;
	}
	.index button {
		text-align: left;
		padding: 0.4rem 0.5rem;
	}
	/* A wide screen: each section's title and purpose on the left, its rows on the right. */
	@media (min-width: 1100px) {
		.group {
			grid-template-columns: 15rem minmax(0, 1fr);
			gap: 2rem;
		}
	}
</style>
