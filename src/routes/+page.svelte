<script lang="ts">
	import { onMount } from 'svelte';
	import { apiJson, authClient, clearSession, type Me } from '#lib/api.ts';
	import Auth from '#lib/Auth.svelte';
	import KanbanBoard from '#lib/KanbanBoard.svelte';

	let me = $state<Me | null>(null);
	let loading = $state(true);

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
		// Full reload drops the realtime client and the previous user's rows.
		location.reload();
	}

	onMount(loadMe);
</script>

<main>
	<header>
		<h1>Maia City</h1>
		{#if me}
			<span class="who">{me.name} · <strong class={me.role}>{me.role}</strong></span>
			<button onclick={signOut}>Sign out</button>
		{/if}
	</header>

	{#if loading}
		<p>Loading…</p>
	{:else if me}
		<KanbanBoard {me} />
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
	.who {
		color: #a0a4ae;
	}
	.admin {
		color: #f5b94a;
	}
	.traveler {
		color: #6cc4ff;
	}
</style>
