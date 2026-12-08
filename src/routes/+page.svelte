<script lang="ts">
	import { errorText } from '../lib/error-text';
	import Logo from '#lib/Logo.svelte';
	import { onMount } from 'svelte';
	import { updated } from '$app/state';
	import {
		authClient,
		clearSession,
		completeHandoff,
		ENV_NAME,
		redeemHandoff,
		type Me
	} from '#lib/api.ts';
	import Auth from '#lib/Auth.svelte';
	import { boot, forget, rememberedMe } from '#lib/session.ts';
	import Icon from '#lib/Icon.svelte';
	import Dashboard from '#lib/Dashboard.svelte';
	import GateLibrary from '#lib/GateLibrary.svelte';
	import GateView from '#lib/GateView.svelte';
	import IntentBoard from '#lib/IntentBoard.svelte';
	import IntentDetail from '#lib/IntentDetail.svelte';
	import Landing from '#lib/Landing.svelte';
	import MaiaChat from '#lib/MaiaChat.svelte';
	import NavPill from '#lib/NavPill.svelte';
	import Members from '#lib/Members.svelte';
	import ResourceLibrary from '#lib/ResourceLibrary.svelte';
	import ResourceView from '#lib/ResourceView.svelte';
	import { readBrainRoute, type Kind, type Screen } from '#lib/brain.ts';
	import { canonicalView } from '#lib/views.ts';
	import Waitlist from '#lib/Waitlist.svelte';
	import { shouldReload } from '#lib/release.ts';

	let me = $state<Me | null>(null);
	let loading = $state(true);
	/** Where we are, kept in the URL so every view can be linked and reloaded:
	 *  ?v=home|intents|resources|gates|members, ?i=I-12, ?r=<uuid> (a resource), ?g=G-3,
	 *  ?s=Security (an open Skill, I-84), ?k=journal&m=<uuid> (the Brain's tab and memory, I-102),
	 *  ?v=stories&c=<uuid> (an open story, I-127; ?v=content before I-139 lands there too),
	 *  ?v=membership (anyone signed in, I-135),
	 *  ?v=game (the citizens' screen, where a paid checkout returns, I-136),
	 *  ?v=journey (levels, invite, village: the onboarding, I-146),
	 *  ?v=inbox (every mail in and out, admins only, I-148),
	 *  ?v=automations (every mail flow, admins only, I-149). */
	type View =
		| 'home'
		| 'intents'
		| 'resources'
		| 'gates'
		| 'members'
		| 'brain'
		| 'stories'
		| 'membership'
		| 'game'
		| 'journey'
		| 'inbox'
		| 'automations';
	type Route = {
		v: View;
		i: string | null;
		r: string | null;
		g: string | null;
		s: string | null;
		k: Kind | Screen | null;
		m: string | null;
		c: string | null;
	};
	const VIEWS: View[] = [
		'home',
		'intents',
		'resources',
		'gates',
		'members',
		'brain',
		'stories',
		'membership',
		'game',
		'journey',
		'inbox',
		'automations'
	];
	function readRoute(): Route {
		const p = new URLSearchParams(location.search);
		const i = p.get('i');
		const r = p.get('r');
		const g = p.get('g');
		const s = p.get('s');
		const v = canonicalView(p.get('v') ?? '') as View;
		// I-139: an old link (?v=content) shows the new name in the address bar too.
		if (p.get('v') && p.get('v') !== v) {
			p.set('v', v);
			history.replaceState(null, '', `?${p}`);
		}
		const brain = readBrainRoute(location.search);
		return {
			v: v && VIEWS.includes(v) ? v : i ? 'intents' : r ? 'resources' : g || s ? 'gates' : 'home',
			i,
			r,
			g,
			s,
			k: brain.kind,
			m: brain.memory,
			c: p.get('c')
		};
	}
	let route = $state<Route>(readRoute());

	function go(next: Partial<Route>) {
		route = { v: 'home', i: null, r: null, g: null, s: null, k: null, m: null, c: null, ...next };
		const url = new URL(location.href);
		for (const k of ['v', 'i', 'r', 'g', 's', 'k', 'm', 'c']) url.searchParams.delete(k);
		if (route.v !== 'home') url.searchParams.set('v', route.v);
		for (const k of ['i', 'r', 'g', 'k', 'm', 'c'] as const)
			if (route[k]) url.searchParams.set(k, route[k]);
		if (route.s) url.searchParams.set('s', route.s);
		// I-72: a new release is out, so this navigation loads it instead of staying on old code.
		if (shouldReload({ updated: updated.current, hidden: false, navigating: true, busy: chatOpen }))
			return location.assign(url);
		history.pushState(null, '', url);
		scrollTo(0, 0);
	}
	const isAdmin = $derived(me?.role === 'admin');
	const view = $derived<View>(route.v);
	let error = $state<string | null>(null);
	/** I-30: the avenMAIA chat, opened from the nav pill's star. */
	let chatOpen = $state(false);
	/** I-72: a tab in the background switches to a new release while nobody looks. */
	function reloadIfAway() {
		if (
			shouldReload({
				updated: updated.current,
				hidden: document.hidden,
				navigating: false,
				busy: chatOpen
			})
		)
			location.reload();
	}
	$effect(reloadIfAway);
	/** Visitors: joining the waitlist and signing in open over the landing page. */
	let dialog = $state<HTMLDialogElement>();
	let authMode = $state<'join' | 'signin'>('join');
	/** Set on the live site when localhost asked to borrow a session. */
	const handoffTo = new URLSearchParams(location.search).get('handoff');

	/** One boot call (I-18); a remembered profile paints the page before it answers. */
	async function loadMe() {
		try {
			me = await boot();
		} catch (e) {
			// Signed out (401/403): forget everything. Unreachable: keep the remembered page.
			if (/→ 40[13]$/.test(e instanceof Error ? e.message : '')) {
				me = null;
				await forget();
			} else if (!me) me = null;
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
		await forget();
		clearSession();
		location.reload();
	}

	async function continueHandoff() {
		try {
			await completeHandoff(handoffTo!);
		} catch (e) {
			error = errorText(e);
		}
	}

	onMount(async () => {
		addEventListener('popstate', () => (route = readRoute()));
		const remembered = handoffTo ? null : rememberedMe();
		if (remembered) {
			me = remembered;
			loading = false;
		}
		await redeemHandoff();
		await loadMe();
	});
</script>

<svelte:document onvisibilitychange={reloadIfAway} />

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
	<main class:fit={me && isAdmin && !handoffTo && view === 'intents' && !route.i}>
		<header>
			<h1>
				<Logo size="2rem" />
				Maia City <span class="env eyebrow" data-env={ENV_NAME}>{ENV_NAME}</span>
			</h1>
			{#if me}
				{#if isAdmin}
					<nav aria-label="Main">
						<button class:on={view === 'home'} onclick={() => go({ v: 'home' })}>Dashboard</button>
						<button class:on={view === 'intents'} onclick={() => go({ v: 'intents' })}>
							Intents
						</button>
						<button class:on={view === 'resources'} onclick={() => go({ v: 'resources' })}>
							Resources
						</button>
						<button class:on={view === 'gates'} onclick={() => go({ v: 'gates' })}>Skills</button>
						<button class:on={view === 'brain'} onclick={() => go({ v: 'brain' })}>Brain</button>
						<button class:on={view === 'stories'} onclick={() => go({ v: 'stories' })}>
							Stories
						</button>
						<button class:on={view === 'membership'} onclick={() => go({ v: 'membership' })}>
							Citizenship
						</button>
						<button class:on={view === 'members'} onclick={() => go({ v: 'members' })}>
							Members
						</button>
						<button class:on={view === 'inbox'} onclick={() => go({ v: 'inbox' })}>Inbox</button>
						<button class:on={view === 'automations'} onclick={() => go({ v: 'automations' })}>
							Automations
						</button>
					</nav>
				{/if}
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
		{:else if me && view === 'journey'}
			<!-- I-146: the onboarding, for everyone signed in; its own chunk. -->
			{#await import('#lib/Journey.svelte') then { default: Journey }}
				<Journey onGame={() => go({ v: 'game' })} />
			{/await}
		{:else if me && !isAdmin}
			<!-- I-135: travelers may become citizens here, on the environments that sell it. -->
			{#if view === 'membership'}
				{#await import('#lib/Membership.svelte') then { default: Membership }}
					<Membership onGame={() => go({ v: 'game' })} />
				{/await}
			{:else if view === 'game'}
				{#await import('#lib/GameScreen.svelte') then { default: GameScreen }}
					<GameScreen onMembership={() => go({ v: 'membership' })} />
				{/await}
			{:else}
				<Waitlist
					{me}
					onMembership={() => go({ v: 'membership' })}
					onJourney={() => go({ v: 'journey' })}
				/>
			{/if}
			<!-- I-71: no account in the top bar; travelers sign out here. -->
			<p class="leave">
				Signed in as {me.name} · <strong class={me.role}>{me.role}</strong>
				<button onclick={signOut}>Sign out</button>
			</p>
		{:else if me}
			{#if view === 'members'}
				<Members {me} />
			{:else if view === 'home'}
				<Dashboard onGo={(v) => go({ v })} />
			{:else if view === 'brain'}
				<!-- I-145: the Brain notebook is its own chunk, fetched when opened. -->
				{#await import('#lib/BrainView.svelte') then { default: BrainView }}
					<BrainView
						kind={route.k ?? 'memories'}
						memory={route.m}
						onKind={(k) => go({ v: 'brain', k })}
						onMemory={(m) => go({ v: 'brain', k: route.k, m })}
					/>
				{/await}
			{:else if view === 'membership'}
				{#await import('#lib/Membership.svelte') then { default: Membership }}
					<Membership onGame={() => go({ v: 'game' })} />
				{/await}
			{:else if view === 'game'}
				{#await import('#lib/GameScreen.svelte') then { default: GameScreen }}
					<GameScreen onMembership={() => go({ v: 'membership' })} />
				{/await}
			{:else if view === 'automations'}
				<!-- I-149: every mail flow, admins only; its own chunk, fetched when opened. -->
				{#await import('#lib/Automations.svelte') then { default: Automations }}
					<Automations />
				{/await}
			{:else if view === 'inbox'}
				<!-- I-148: every mail, admins only; its own chunk, fetched when opened. -->
				{#await import('#lib/Inbox.svelte') then { default: Inbox }}
					<Inbox />
				{/await}
			{:else if view === 'stories'}
				<!-- I-127: the Stories view is its own chunk, fetched when opened. -->
				{#await import('#lib/StoriesView.svelte') then { default: StoriesView }}
					<StoriesView story={route.c} onStory={(c) => go({ v: 'stories', c })} />
				{/await}
			{:else if view === 'gates' && route.g}
				{#key route.g}
					<GateView
						name={route.g}
						onClose={() => go({ v: 'gates' })}
						onIntent={(i) => go({ v: 'intents', i })}
					/>
				{/key}
			{:else if view === 'gates'}
				<GateLibrary
					skill={route.s}
					onSkill={(s) => go({ v: 'gates', s })}
					onOpen={(g) => go({ v: 'gates', g })}
				/>
			{:else if view === 'resources' && route.r}
				{#key route.r}
					<ResourceView
						id={route.r}
						onClose={() => go({ v: 'resources' })}
						onIntent={(i) => go({ v: 'intents', i })}
					/>
				{/key}
			{:else if view === 'resources'}
				<ResourceLibrary
					onOpen={(r) => go({ v: 'resources', r })}
					onRecord={(n) =>
						n.startsWith('G-') ? go({ v: 'gates', g: n }) : go({ v: 'intents', i: n })}
				/>
			{:else if route.i}
				{#key route.i}
					<IntentDetail
						name={route.i}
						onClose={() => go({ v: 'intents' })}
						onGate={(g) => go({ v: 'gates', g })}
						onIntent={(i) => go({ v: 'intents', i })}
					/>
				{/key}
			{:else}
				<IntentBoard onOpen={(i) => go({ v: 'intents', i })} />
			{/if}
			<!-- I-71: the account lives in the pill's right wing (admins; G-47 keeps the pill theirs). -->
			<NavPill
				{me}
				onHome={() => go({ v: 'home' })}
				onMaia={() => (chatOpen = !chatOpen)}
				onSignOut={signOut}
			/>
			{#if chatOpen}
				<MaiaChat
					onClose={() => (chatOpen = false)}
					onIntent={(i) => ((chatOpen = false), go({ v: 'intents', i }))}
				/>
			{/if}
		{:else}
			<!-- Our sign-in is drawn for the navy brand, so it keeps a navy card on the paper app. -->
			<div class="account-card"><Auth onSignedIn={loadMe} /></div>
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
	.account-card {
		max-width: 560px;
		margin: 3rem auto;
		padding: 40px;
		border-radius: 28px;
		background: linear-gradient(180deg, #121c40, #0c1830);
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
		max-width: 1400px;
		margin: 0 auto;
		padding: 1rem 1.25rem 7rem;
	}
	/* I-48: on the board the page does not scroll; main fills the space left and the columns scroll. */
	main.fit {
		min-height: 0;
		/* I-57: the columns run to the bottom; each column keeps the nav pill's room itself. */
		padding-bottom: 0.75rem;
		display: flex;
		flex-direction: column;
	}
	/* I-40: the bar with the tabs stays in view while the page scrolls; under the nav pill and chat. */
	header {
		position: sticky;
		top: 0.5rem;
		z-index: 30;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.8rem;
		margin-bottom: 1rem;
		padding: 0.55rem 0.9rem;
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}
	h1 {
		margin: 0;
		font-size: 1.45rem;
		flex: 1;
		display: flex;
		align-items: center;
		gap: 0.8rem;
	}
	.env {
		font-family: var(--sans);
		padding: 0.25rem 0.7rem;
		border-radius: 999px;
		background: var(--bg);
	}
	.env[data-env='live'] {
		background: #e2eedb;
		color: var(--green);
	}
	/* I-104: the tabs never widen the page: past the bar's width they scroll in their own box. */
	nav {
		display: flex;
		gap: 0.3rem;
		max-width: 100%;
		min-width: 0;
		overflow-x: auto;
		scrollbar-width: none;
		padding: 0.2rem;
		border-radius: 999px;
		background: var(--bg);
	}
	nav button {
		flex: none;
		border-color: transparent;
		background: transparent;
	}
	nav button.on {
		background: var(--card-2);
		border-color: var(--line);
		box-shadow: 0 1px 2px rgb(22 41 74 / 8%);
	}
	.leave {
		margin-top: 1.5rem;
		color: var(--muted);
		display: flex;
		gap: 0.6rem;
		align-items: center;
		justify-content: center;
	}
	.leave .traveler {
		color: var(--navy);
	}
	.handoff {
		background: var(--card);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 1.4rem;
	}
	.error {
		color: var(--red);
	}
</style>
