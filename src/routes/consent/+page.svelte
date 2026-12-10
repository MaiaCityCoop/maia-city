<script lang="ts">
	import { errorText } from '../../lib/data.svelte';
	import { onMount } from 'svelte';
	import { authClient } from '#lib/api.ts';
	import { clientName, decide, isOAuthRequest } from '#lib/oauth.ts';

	let app = $state('An app');
	let you = $state<string | null>(null);
	let busy = $state(false);
	let error = $state<string | null>(null);

	async function answer(accept: boolean) {
		busy = true;
		error = null;
		try {
			await decide(accept);
		} catch (e) {
			error = errorText(e);
			busy = false;
		}
	}

	onMount(async () => {
		if (!isOAuthRequest()) {
			location.href = '../';
			return;
		}
		const params = new URLSearchParams(location.search);
		const [{ data }, appName] = await Promise.all([
			authClient.getSession(),
			clientName(params.get('client_id') ?? '')
		]);
		you = data?.user.name ?? null;
		app = appName;
	});
</script>

<main class="oauth">
	<h1>{app} wants to act as {you ?? 'you'}</h1>
	<p>
		It will use the Maia City MCP with your role in each environment. MCP is only open to admins.
		You can revoke this at any time by signing out everywhere.
	</p>
	<div class="actions">
		<button onclick={() => answer(true)} disabled={busy}>Allow</button>
		<button onclick={() => answer(false)} disabled={busy}>Deny</button>
	</div>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
</main>

<style>
	.oauth {
		max-width: 460px;
		margin: 4rem auto;
		padding: 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}
	h1 {
		font-size: 1.3rem;
		margin: 0;
	}
	p {
		color: var(--muted);
		margin: 0;
	}
	.actions {
		display: flex;
		gap: 0.6rem;
	}
	.error {
		color: var(--red);
	}
</style>
