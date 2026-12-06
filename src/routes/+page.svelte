<script lang="ts">
	import { onMount } from 'svelte';
	import {
		apiJson,
		authClient,
		clearSession,
		completeHandoff,
		ENV_NAME,
		redeemHandoff,
		type Me
	} from '#lib/api.ts';
	import Auth from '#lib/Auth.svelte';
	import Icon from '#lib/Icon.svelte';
	import IntentBoard from '#lib/IntentBoard.svelte';
	import IntentDetail from '#lib/IntentDetail.svelte';
	import Members from '#lib/Members.svelte';

	let me = $state<Me | null>(null);
	let loading = $state(true);
	let view = $state<'board' | 'members'>('board');
	/** The open intent ("I-12"), kept in the URL (?i=I-12) so it can be linked and reloaded. */
	let openIntent = $state<string | null>(new URLSearchParams(location.search).get('i'));

	function showIntent(name: string | null) {
		openIntent = name;
		view = 'board';
		const url = new URL(location.href);
		if (name) url.searchParams.set('i', name);
		else url.searchParams.delete('i');
		history.pushState(null, '', url);
	}
	let error = $state<string | null>(null);
	/** Set on the live site when localhost asked to borrow a session. */
	const handoffTo = new URLSearchParams(location.search).get('handoff');

	async function loadMe() {
		try {
			me = await apiJson<Me>('/api/me');
		} catch {
			me = null;
		} finally {
			loading = false;
		}
	}

	async function signOut() {
		await authClient.signOut().catch(() => {});
		clearSession();
		location.reload();
	}

	async function continueHandoff() {
		try {
			await completeHandoff(handoffTo!);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	onMount(async () => {
		addEventListener('popstate', () => {
			openIntent = new URLSearchParams(location.search).get('i');
		});
		await redeemHandoff();
		await loadMe();
	});
</script>

<main>
	<header>
		<h1>
			<span class="mark"><Icon name="live" size={22} /></span>
			Maia City <span class="env eyebrow" data-env={ENV_NAME}>{ENV_NAME}</span>
		</h1>
		{#if me}
			<span class="who">{me.name} · <strong class={me.role}>{me.role}</strong></span>
			{#if view !== 'board' || openIntent}<button onclick={() => showIntent(null)}>
					Intents
				</button>{/if}
			{#if me.role === 'admin' && view !== 'members'}
				<button onclick={() => (view = 'members')}>Members</button>
			{/if}
			<button onclick={signOut}>Sign out</button>
		{/if}
	</header>

	{#if error}<p class="error" role="alert">{error}</p>{/if}

	{#if loading}
		<p>Loading…</p>
	{:else if me && handoffTo}
		<section class="handoff">
			<p>Sign <strong>{handoffTo}</strong> in as <strong>{me.name}</strong>?</p>
			<button onclick={continueHandoff}>Continue to {handoffTo}</button>
		</section>
	{:else if me}
		{#if view === 'members'}
			<Members {me} />
		{:else if openIntent}
			{#key openIntent}
				<IntentDetail name={openIntent} onClose={() => showIntent(null)} />
			{/key}
		{:else}
			<IntentBoard onOpen={showIntent} />
		{/if}
	{:else}
		<Auth onSignedIn={loadMe} />
	{/if}
</main>

<style>
	main {
		max-width: 1400px;
		margin: 0 auto;
		padding: 1rem 1.25rem;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.8rem;
		margin-bottom: 1rem;
		padding: 0.55rem 0.9rem;
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}
	h1 {
		margin: 0;
		font-size: 1.45rem;
		flex: 1;
		display: flex;
		align-items: center;
		gap: 0.8rem;
	}
	.mark {
		width: 2rem;
		height: 2rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--navy);
		color: var(--amber);
		box-shadow: 0 0 0 3px var(--amber);
	}
	.env {
		font-family: var(--sans);
		padding: 0.25rem 0.7rem;
		border-radius: 999px;
		background: var(--bg);
	}
	.env[data-env='live'] {
		background: #e2eedb;
		color: var(--green);
	}
	.who {
		color: var(--muted);
	}
	.admin {
		color: #9a6a0b;
	}
	.traveler {
		color: var(--navy);
	}
	.handoff {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 1.4rem;
	}
	.error {
		color: var(--red);
	}
</style>
