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
	import Landing from '#lib/Landing.svelte';
	import Members from '#lib/Members.svelte';

	let me = $state<Me | null>(null);
	let loading = $state(true);
	let view = $state<'board' | 'members'>('board');
	let error = $state<string | null>(null);
	/** Sign-up and sign-in open over the landing page. */
	let dialog = $state<HTMLDialogElement>();
	let authMode = $state<'join' | 'signin'>('join');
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

	function openAccount(mode: 'join' | 'signin') {
		authMode = mode;
		dialog?.showModal();
	}

	async function signedIn() {
		dialog?.close();
		await loadMe();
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

{#if !me && !handoffTo}
	<Landing onJoin={() => openAccount('join')} onSignIn={() => openAccount('signin')} />
	<dialog
		bind:this={dialog}
		class="account"
		aria-label={authMode === 'join' ? 'Join the waitlist' : 'Sign in'}
		onclick={(e) => e.target === dialog && dialog?.close()}
	>
		<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}>
			&#215;
		</button>
		<Auth onSignedIn={signedIn} mode={authMode} />
	</dialog>
{:else}
	<main>
		<header>
			<h1>Maia City <span class="env" data-env={ENV_NAME}>{ENV_NAME}</span></h1>
			{#if me}
				<span class="who">{me.name} · <strong class={me.role}>{me.role}</strong></span>
				{#if view !== 'board'}<button onclick={() => (view = 'board')}>Board</button>{/if}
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
			{:else}
				<KanbanBoard {me} />
			{/if}
		{:else}
			<Auth onSignedIn={loadMe} />
		{/if}
	</main>
{/if}

<style>
	.account {
		width: min(560px, calc(100vw - 24px));
		box-sizing: border-box;
		padding: 40px 40px 36px;
		border: 1px solid rgba(255, 244, 220, 0.16);
		border-radius: 28px;
		background:
			radial-gradient(120% 80% at 100% 0%, rgba(243, 154, 30, 0.16), transparent 60%),
			linear-gradient(180deg, #121c40, #0c1830);
		color: #fff4dc;
		box-shadow: 0 30px 80px rgba(4, 8, 24, 0.55);
	}
	.account[open] {
		animation: rise 0.22s ease-out;
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(12px) scale(0.98);
		}
	}
	.account::backdrop {
		background: rgba(6, 10, 28, 0.62);
		backdrop-filter: blur(6px);
	}
	.close {
		position: absolute;
		top: 16px;
		right: 16px;
		width: 40px;
		height: 40px;
		padding: 0;
		border: 1.5px solid rgba(255, 244, 220, 0.22);
		border-radius: 999px;
		background: none;
		color: #fff4dc;
		font-size: 20px;
		line-height: 1;
	}
	.close:hover {
		border-color: #fff4dc;
	}
	@media (max-width: 560px) {
		.account {
			padding: 32px 22px 26px;
		}
	}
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
