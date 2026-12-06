<script lang="ts">
	import { authClient, SIGNIN, startHandoff } from './api';

	let { onSignedIn }: { onSignedIn: () => void } = $props();

	let name = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	async function run(action: () => Promise<{ error: { message?: string } | null }>) {
		busy = true;
		error = null;
		try {
			const res = await action();
			if (res.error) throw new Error(res.error.message ?? 'Passkey failed');
			onSignedIn();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	const signUp = () =>
		run(() =>
			authClient.passkey.addPasskey({ name: 'Maia City', context: name, createSession: true })
		);
	const signIn = () => run(() => authClient.signIn.passkey());
</script>

{#if SIGNIN === 'handoff'}
	<section>
		<div class="card">
			<h2>Sign in</h2>
			<p>
				Accounts live on Maia City (live). Sign in there with your passkey and you come straight
				back here.
			</p>
			<button onclick={startHandoff}>Sign in with your Maia City account</button>
		</div>
	</section>
{:else}
	<section>
		<div class="card">
			<h2>Sign in</h2>
			<p>One Maia City account for every environment.</p>
			<button onclick={signIn} disabled={busy}>Sign in with passkey</button>
		</div>

		<form
			class="card"
			onsubmit={(e) => {
				e.preventDefault();
				signUp();
			}}
		>
			<h2>Create account</h2>
			<p>No password. Your device creates a passkey.</p>
			<input bind:value={name} placeholder="Your name" required maxlength="40" />
			<button type="submit" disabled={busy || !name.trim()}>Sign up with passkey</button>
		</form>

		{#if error}<p class="error" role="alert">{error}</p>{/if}
	</section>
{/if}

<style>
	section {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 1rem;
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 1.2rem;
	}
	h2 {
		margin: 0;
		font-size: 1.05rem;
	}
	p {
		margin: 0;
		color: var(--muted);
	}
	.error {
		grid-column: 1 / -1;
		color: var(--red);
	}
</style>
