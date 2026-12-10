<script lang="ts">
	import { errorText } from '../../lib/data.svelte';
	import { onMount } from 'svelte';
	import { authClient } from '#lib/api.ts';
	import { continueAs, isOAuthRequest } from '#lib/oauth.ts';

	// An agent (e.g. Claude) wants to act as you. Sign in with your passkey, or continue
	// as the account you're already signed in with; then you approve on the next page.
	let name = $state<string | null>(null);
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);

	async function run(step: () => Promise<void>) {
		busy = true;
		error = null;
		try {
			await step();
		} catch (e) {
			error = errorText(e);
			busy = false;
		}
	}

	const signIn = () =>
		run(async () => {
			const res = await authClient.signIn.passkey();
			if (res.error) throw new Error(res.error.message ?? 'Passkey failed');
			await continueAs();
		});

	onMount(async () => {
		if (!isOAuthRequest()) {
			location.href = '../';
			return;
		}
		const { data } = await authClient.getSession();
		name = data?.user.name ?? null;
		loading = false;
	});
</script>

<main class="oauth">
	<h1>Sign in to connect an agent</h1>
	<p class="hint">An app such as Claude asked to use Maia City on your behalf.</p>
	{#if loading}
		<p>Loading…</p>
	{:else if name}
		<button onclick={() => run(continueAs)} disabled={busy}>Continue as {name}</button>
		<p class="hint">
			Not you? <button class="link" onclick={signIn} disabled={busy}>Use another passkey</button>
		</p>
	{:else}
		<button onclick={signIn} disabled={busy}>Sign in with passkey</button>
	{/if}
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
	.hint {
		color: var(--muted);
		margin: 0;
	}
	.link {
		border: none;
		background: none;
		color: var(--navy);
		padding: 0;
	}
	.error {
		color: var(--red);
	}
</style>
