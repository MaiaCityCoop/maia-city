<script lang="ts">
	import { errorText } from './data.svelte';
	import '@fontsource-variable/bricolage-grotesque';
	import '@fontsource-variable/unbounded';
	import '@fontsource/ibm-plex-mono/400.css';
	import { authClient, SIGNIN, startHandoff } from './api';

	let { onSignedIn, mode = 'join' }: { onSignedIn: () => void; mode?: 'join' | 'signin' } =
		$props();

	let name = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	async function run(action: () => Promise<{ error: { message?: string } | null }>) {
		busy = true;
		error = null;
		try {
			const res = await action();
			if (res.error) throw new Error(res.error.message ?? 'That did not work. Try again.');
			onSignedIn();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	// I-177: name is the passkey's user name in the person's keychain (Samuel, not the site's name;
	// the site is the relying party, Maia City, already).
	const signUp = () =>
		run(() =>
			authClient.passkey.addPasskey({ name: name.trim(), context: name, createSession: true })
		);
	const signIn = () => run(() => authClient.signIn.passkey());
</script>

<section class="auth">
	{#if SIGNIN === 'handoff'}
		<p class="kicker">MAIA CITY</p>
		<h2>Welcome, <span>founder.</span></h2>
		<p class="note">
			Your Maia City account lives on maia.city. Sign in there and you come straight back here.
		</p>
		<button type="button" class="primary" onclick={startHandoff}>Sign in on Maia City</button>
	{:else}
		<p class="kicker">{mode === 'join' ? 'THE WAITLIST' : 'WELCOME BACK'}</p>
		<h2>
			{#if mode === 'join'}Claim your place <span>in Maia City.</span>{:else}Good to see you,
				<span>founder.</span>{/if}
		</h2>

		<form
			class="join"
			onsubmit={(e) => {
				e.preventDefault();
				signUp();
			}}
		>
			<label for="founder-name">Your name</label>
			<div class="row">
				<input
					id="founder-name"
					bind:value={name}
					placeholder="Your name"
					required
					maxlength="40"
					autocomplete="nickname"
				/>
				<button type="submit" class="primary" disabled={busy || !name.trim()}>
					Claim my place
				</button>
			</div>
			<p class="note">No password, no email. Your device keeps your key.</p>
		</form>

		<div class="or"><span>ALREADY A FOUNDER?</span></div>
		<button type="button" class="secondary" onclick={signIn} disabled={busy}>
			Sign in with this device
		</button>
	{/if}

	{#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
	.auth {
		--gold: var(--glow);
		--sunflower: #f39a1e;
		--ground: var(--night);
		display: flex;
		flex-direction: column;
		gap: 18px;
		color: var(--cream);
		font-family: var(--grotesque);
	}
	.kicker {
		margin: 0;
		font-family: var(--display);
		font-size: 11px;
		letter-spacing: 0.24em;
		color: var(--gold);
	}
	h2 {
		margin: -8px 0 4px;
		font-family: var(--grotesque);
		color: var(--cream);
		font-weight: 800;
		font-size: 34px;
		line-height: 1.02;
		letter-spacing: -0.035em;
	}
	h2 span {
		color: var(--gold);
	}
	.join {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	label {
		font-family: var(--mono);
		font-size: 11px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: color-mix(in srgb, var(--cream) 60%, transparent);
	}
	.row {
		display: flex;
		gap: 10px;
	}
	input {
		flex: 1;
		min-width: 0;
		height: 54px;
		box-sizing: border-box;
		padding: 0 22px;
		border: 1.5px solid color-mix(in srgb, var(--cream) 22%, transparent);
		border-radius: 999px;
		background: color-mix(in srgb, var(--cream) 4%, transparent);
		color: var(--cream);
		font-family: var(--grotesque);
		font-size: 18px;
		font-weight: 600;
	}
	input::placeholder {
		color: color-mix(in srgb, var(--cream) 35%, transparent);
	}
	input:focus {
		outline: none;
		border-color: var(--gold);
		box-shadow: 0 0 0 4px color-mix(in srgb, var(--glow) 18%, transparent);
	}
	button {
		height: 54px;
		border-radius: 999px;
		padding: 0 28px;
		font-family: var(--display);
		font-weight: 500;
		font-size: 13px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		white-space: nowrap;
		transition:
			transform 0.15s,
			filter 0.15s;
	}
	.primary {
		border: 0;
		background: var(--gold);
		color: var(--ground);
		box-shadow: 0 0 30px color-mix(in srgb, var(--glow) 30%, transparent);
	}
	.primary:hover:not(:disabled) {
		transform: scale(1.03);
		filter: brightness(1.06);
	}
	.secondary {
		border: 1.5px solid color-mix(in srgb, var(--cream) 30%, transparent);
		background: none;
		color: var(--cream);
	}
	.secondary:hover:not(:disabled) {
		border-color: var(--cream);
	}
	button:focus-visible {
		outline: 2px solid var(--cream);
		outline-offset: 3px;
	}
	.note {
		margin: 0;
		font-family: var(--mono);
		font-size: 12px;
		line-height: 1.6;
		color: color-mix(in srgb, var(--cream) 60%, transparent);
	}
	.or {
		display: flex;
		align-items: center;
		gap: 14px;
		margin-top: 6px;
		font-family: var(--mono);
		font-size: 11px;
		letter-spacing: 0.16em;
		color: color-mix(in srgb, var(--cream) 45%, transparent);
	}
	.or::before,
	.or::after {
		content: '';
		flex: 1;
		height: 1px;
		background: color-mix(in srgb, var(--cream) 16%, transparent);
	}
	.error {
		margin: 0;
		font-family: var(--mono);
		font-size: 12px;
		color: var(--coral);
	}
	@media (max-width: 560px) {
		.row {
			flex-direction: column;
		}
		h2 {
			font-size: 28px;
		}
	}
</style>
