<script lang="ts">
	import { action } from './data.svelte';
	import '@fontsource-variable/bricolage-grotesque';
	import '@fontsource-variable/unbounded';
	import '@fontsource/ibm-plex-mono/400.css';
	import { authClient, SIGNIN, startHandoff } from './api';

	let { onSignedIn, mode = 'join' }: { onSignedIn: () => void; mode?: 'join' | 'signin' } =
		$props();

	let name = $state('');
	// I-329: signing in or up is one action (data.svelte.ts): busy while it runs, its error kept.
	const auth = action(async (call: () => Promise<{ error: { message?: string } | null }>) => {
		const res = await call();
		if (res.error) throw new Error(res.error.message ?? 'That did not work. Try again.');
		onSignedIn();
	});
	const busy = $derived(auth.busy);

	// I-177: name is the passkey's user name in the person's keychain (Samuel, not the site's name;
	// the site is the relying party, Maia City, already).
	const signUp = () =>
		auth.run(() =>
			authClient.passkey.addPasskey({ name: name.trim(), context: name, createSession: true })
		);
	const signIn = () => auth.run(() => authClient.signIn.passkey());
</script>

<section class="auth">
	{#if SIGNIN === 'handoff'}
		<p class="kicker text-xs tracking-wide">MAIA CITY</p>
		<h2 class="text-3xl tracking-tight">Welcome, <span>founder.</span></h2>
		<p class="note text-sm">
			Your Maia City account lives on maia.city. Sign in there and you come straight back here.
		</p>
		<button type="button" class="primary text-sm tracking-button" onclick={startHandoff}>
			Sign in on Maia City
		</button>
	{:else}
		<p class="kicker text-xs tracking-wide">{mode === 'join' ? 'THE WAITLIST' : 'WELCOME BACK'}</p>
		<h2 class="text-3xl tracking-tight">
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
			<label class="text-xs tracking-label" for="founder-name">Your name</label>
			<div class="row">
				<input
					id="founder-name"
					class="radius-pill text-lg"
					bind:value={name}
					placeholder="Your name"
					required
					maxlength="40"
					autocomplete="nickname"
				/>
				<button
					type="submit"
					class="primary text-sm tracking-button"
					disabled={busy || !name.trim()}
				>
					Claim my place
				</button>
			</div>
			<p class="note text-sm">No password, no email. Your device keeps your key.</p>
		</form>

		<div class="or text-xs tracking-label"><span>ALREADY A FOUNDER?</span></div>
		<button
			type="button"
			class="secondary text-sm tracking-button"
			onclick={signIn}
			disabled={busy}
		>
			Sign in with this device
		</button>
	{/if}

	{#if auth.error}<p class="error text-sm" role="alert">{auth.error}</p>{/if}
</section>

<style>
	.auth {
		--gold: var(--glow);
		--sunflower: #f39a1e;
		--ground: var(--night);
		/* the global .error reads --red: on the night card it is coral */
		--red: var(--coral);
		display: flex;
		flex-direction: column;
		gap: 18px;
		color: var(--cream);
		font-family: var(--grotesque);
	}
	.kicker {
		margin: 0;
		font-family: var(--display);
		color: var(--gold);
	}
	h2 {
		margin: -8px 0 4px;
		font-family: var(--grotesque);
		color: var(--cream);
		font-weight: 800;
		line-height: 1.02;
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
		background: color-mix(in srgb, var(--cream) 4%, transparent);
		color: var(--cream);
		font-family: var(--grotesque);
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
		padding: 0 28px;
		font-family: var(--display);
		font-weight: 500;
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
		line-height: 1.6;
		color: color-mix(in srgb, var(--cream) 60%, transparent);
	}
	.or {
		display: flex;
		align-items: center;
		gap: 14px;
		margin-top: 6px;
		font-family: var(--mono);
		color: color-mix(in srgb, var(--cream) 45%, transparent);
	}
	.or::before,
	.or::after {
		content: '';
		flex: 1;
		height: 1px;
		background: color-mix(in srgb, var(--cream) 16%, transparent);
	}
	/* the error line: the global error rule, coral here, in the card's mono */
	.auth > [role='alert'] {
		margin: 0;
		font-family: var(--mono);
	}
	@media (max-width: 560px) {
		.row {
			flex-direction: column;
		}
	}
</style>
