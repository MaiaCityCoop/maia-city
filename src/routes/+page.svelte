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
	import KanbanBoard from '#lib/KanbanBoard.svelte';
	import Members from '#lib/Members.svelte';
	import AgentKeys from '#lib/AgentKeys.svelte';

	let me = $state<Me | null>(null);
	let loading = $state(true);
	let view = $state<'board' | 'members' | 'keys'>('board');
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
		await redeemHandoff();
		await loadMe();
	});
</script>

<main>
	<header>
		<h1>Maia City <span class="env" data-env={ENV_NAME}>{ENV_NAME}</span></h1>
		{#if me}
			<span class="who">{me.name} · <strong class={me.role}>{me.role}</strong></span>
			{#if view !== 'board'}<button onclick={() => (view = 'board')}>Board</button>{/if}
			{#if me.role === 'admin' && view !== 'members'}
				<button onclick={() => (view = 'members')}>Members</button>
			{/if}
			{#if view !== 'keys'}<button onclick={() => (view = 'keys')}>Agent keys</button>{/if}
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
		{:else if view === 'keys'}
			<AgentKeys />
		{:else}
			<KanbanBoard {me} />
		{/if}
	{:else}
		<Auth onSignedIn={loadMe} />
	{/if}
</main>

<style>
	main {
		max-width: 1100px;
		margin: 0 auto;
		padding: 1.5rem;
	}
	header {
		display: flex;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1.5rem;
	}
	h1 {
		margin: 0;
		font-size: 1.3rem;
		flex: 1;
	}
	.env {
		font-size: 0.75rem;
		font-weight: 500;
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		background: #2a2f3a;
		color: #c9cdd6;
		vertical-align: middle;
	}
	.env[data-env='live'] {
		background: #1f4d33;
		color: #8ff0b5;
	}
	.who {
		color: #a0a4ae;
	}
	.admin {
		color: #f5b94a;
	}
	.traveler {
		color: #6cc4ff;
	}
	.handoff {
		background: #171a21;
		border: 1px solid #262a33;
		border-radius: 10px;
		padding: 1.2rem;
	}
	.error {
		color: #ff7a7a;
	}
</style>
