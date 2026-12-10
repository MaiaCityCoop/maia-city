<script lang="ts">
	import { errorText } from './data.svelte';
	import '@fontsource-variable/bricolage-grotesque';
	import '@fontsource-variable/unbounded';
	import '@fontsource/ibm-plex-mono/400.css';
	import { authClient, SIGNIN, startHandoff } from './api';
	import HexButton from './HexButton.svelte';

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
		<HexButton onclick={startHandoff}>Sign in on Maia City</HexButton>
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
			<input
				id="founder-name"
				bind:value={name}
				placeholder="Your name"
				required
				maxlength="40"
				autocomplete="nickname"
			/>
			<HexButton type="submit" disabled={busy || !name.trim()}>Claim my place</HexButton>
			<p class="note">No password, no email. Your device keeps your key.</p>
		</form>

		<div class="or"><span>ALREADY A FOUNDER?</span></div>
		<HexButton variant="secondary" onclick={signIn} disabled={busy}>
			Sign in with this device
		</HexButton>
	{/if}

	{#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
	.auth {
		--gold: var(--glow);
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
	/* No flex: 1 here: along the form's column it would beat the height and squash the field. */
	input {
		width: 100%;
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
		h2 {
			font-size: 28px;
		}
	}
</style>
