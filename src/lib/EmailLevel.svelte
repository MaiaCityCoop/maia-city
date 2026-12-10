<script lang="ts">
	// I-146 level 2: the signed-in passkey account adds an email by Better Auth's emailOTP
	// change-email code round trip, on the same user. The only inputs outside sign-in, consent,
	// Members and the chat: G-5 names this file (Samuel, 2026-12-08).
	import { action } from './data.svelte';
	import { authClient, refreshToken } from './api';

	let { onVerified }: { onVerified: () => void } = $props();

	let email = $state('');
	let code = $state('');
	let sent = $state(false);
	// I-329: each step is one action (data.svelte.ts): busy while it runs, its error kept.
	const step = action(
		async (call: () => Promise<{ error: { message?: string } | null }>, done: () => void) => {
			const res = await call();
			if (res.error) throw new Error(res.error.message ?? 'That did not work. Try again.');
			done();
		}
	);
	const busy = $derived(step.busy);

	const send = () =>
		step.run(
			() => authClient.emailOtp.requestEmailChange({ newEmail: email.trim() }),
			() => (sent = true)
		);
	const confirm = () =>
		step.run(
			() => authClient.emailOtp.changeEmail({ newEmail: email.trim(), otp: code.trim() }),
			() => {
				refreshToken();
				onVerified();
			}
		);
</script>

<section class="level" aria-label="Add your email">
	{#if !sent}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				send();
			}}
		>
			<label class="text-sm" for="level-email">Your email</label>
			<input
				id="level-email"
				class="radius-pill"
				type="email"
				bind:value={email}
				placeholder="you@example.org"
				required
				maxlength="320"
				autocomplete="email"
			/>
			<button type="submit" class="go" disabled={busy || !email.trim()}>Send code</button>
			<p class="hint text-sm">We send a code to check it is yours. Your passkey stays your key.</p>
		</form>
	{:else}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				confirm();
			}}
		>
			<label class="text-sm" for="level-code">The code sent to {email}</label>
			<input
				id="level-code"
				class="radius-pill"
				bind:value={code}
				placeholder="123456"
				required
				inputmode="numeric"
				maxlength="6"
				autocomplete="one-time-code"
			/>
			<button type="submit" class="go" disabled={busy || code.trim().length < 6}>Confirm</button>
			<button type="button" onclick={() => (sent = false)} disabled={busy}>Another email</button>
		</form>
	{/if}
	{#if step.error}
		<p class="error" role="alert">{step.error}</p>
	{/if}
</section>

<style>
	.level form {
		display: grid;
		gap: 0.6rem;
		text-align: left;
	}
	label {
		color: var(--muted);
	}
	input {
		padding: 0.7rem 1rem;
		border: 1px solid var(--muted);
	}
	.go {
		background: var(--amber);
		border-color: var(--amber);
		color: var(--ink);
	}
	.hint {
		margin: 0;
		color: var(--muted);
	}
</style>
