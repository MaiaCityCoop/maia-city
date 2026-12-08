<script lang="ts">
	// I-146: where a person stands in Maia City, and the one next step. Level 1 traveler (passkey,
	// the mock sandbox), level 2 (a verified email by code),
	// level 3 by invitation (24 h to pay through the Polar checkout), citizen, villager. The server
	// decides every level (onboarding.status); buttons only here, the email and code fields live in
	// EmailLevel.svelte (G-5). Levels and game are mocks.
	import EmailLevel from './EmailLevel.svelte';
	import { errorText } from './error-text';
	import { op } from './intents.svelte';

	type Status = {
		level: 1 | 2 | 3;
		stage: 'traveler' | 'verified' | 'invited' | 'citizen' | 'villager';
		email: string | null;
		invite: { by: string; expires_at: string; valid: boolean } | null;
		village: { id: string; name: string } | null;
		villages: { id: string; name: string }[];
	};

	let { onGame }: { onGame: () => void } = $props();

	let s = $state<Status | null>(null);
	let error = $state<string | null>(null);
	let busy = $state(false);
	let addingEmail = $state(false);

	const STEPS = ['Traveler', 'Email', 'Invited', 'Citizen', 'Village'];
	const ORDER = ['traveler', 'verified', 'invited', 'citizen', 'villager'];
	const at = $derived(s ? ORDER.indexOf(s.stage) : -1);
	const until = (t: string) => `${t.slice(0, 16).replace('T', ' ')} UTC`;

	const load = () =>
		op<Status>('onboarding.status').then(
			(r) => (s = r),
			(e) => (error = errorText(e))
		);
	$effect(() => {
		load();
	});

	async function act(run: () => Promise<void>) {
		busy = true;
		error = null;
		try {
			await run();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	const pay = () =>
		act(async () => {
			const { url } = await op<{ url: string }>('billing.checkout', {
				product: 'maia-citizen',
				origin: location.origin
			});
			location.assign(url);
		});
	const join = (village: string) =>
		act(async () => {
			s = await op<Status>('village.join', { village });
		});
</script>

<section class="journey" aria-label="Your journey">
	<p class="eyebrow">Maia City · Your journey</p>
	{#if s}
		<ol class="steps">
			{#each STEPS as label, i (label)}
				<li class:done={i < at} class:here={i === at}>{label}</li>
			{/each}
		</ol>

		{#if s.stage === 'traveler'}
			<h2>Level 1 · Traveler</h2>
			<p class="line">Your passkey is your key. The sandbox is open to you (a mock for now).</p>
			<div class="sandbox" aria-label="Sandbox">Sandbox · level 1</div>
			{#if addingEmail}
				<EmailLevel
					onVerified={() => {
						addingEmail = false;
						load();
					}}
				/>
			{:else}
				<button class="primary" onclick={() => (addingEmail = true)}>
					Add your email: level 2
				</button>
			{/if}
		{:else if s.stage === 'verified'}
			<h2>Level 2</h2>
			<p class="line">
				Your email {s.email} is verified, and your level 2 budget is on its way by mail.
			</p>
			<p class="line">
				Level 3 is by invitation: a citizen invites you{s.invite
					? `. Your last invitation from ${s.invite.by} ended ${until(s.invite.expires_at)}`
					: ''}.
			</p>
		{:else if s.stage === 'invited' && s.invite}
			<h2>Level 3 · Invited</h2>
			<p class="line">
				{s.invite.by} invites you to become a citizen. The invitation holds until
				{until(s.invite.expires_at)}.
			</p>
			<button class="primary" onclick={pay} disabled={busy}>Become a citizen</button>
		{:else if s.stage === 'citizen'}
			<h2>Citizen</h2>
			<p class="line">Welcome, citizen. Choose your village.</p>
			<ul class="villages">
				{#each s.villages as v (v.id)}
					<li>
						<span>{v.name}</span>
						<button class="primary" onclick={() => join(v.id)} disabled={busy}>Join</button>
					</li>
				{/each}
			</ul>
		{:else if s.stage === 'villager' && s.village}
			<h2>{s.village.name}</h2>
			<p class="line">You live in {s.village.name}.</p>
			<button class="primary" onclick={onGame}>Open the game</button>
		{/if}
	{:else if !error}
		<p>Loading…</p>
	{/if}
	{#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
	.journey {
		max-width: 40rem;
		margin: 3rem auto;
		padding: 2.4rem 2rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
		text-align: center;
	}
	.steps {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.4rem;
		margin: 1rem 0 1.4rem;
		padding: 0;
		list-style: none;
		font-size: 0.8rem;
	}
	.steps li {
		padding: 0.2rem 0.7rem;
		border-radius: 999px;
		border: 1px solid var(--line, rgba(0, 0, 0, 0.12));
		color: var(--muted);
	}
	.steps li.done {
		color: var(--ink);
	}
	.steps li.here {
		background: var(--amber);
		border-color: var(--amber);
		color: var(--ink);
	}
	h2 {
		margin: 0.4rem 0 0.8rem;
		font-size: clamp(1.8rem, 5vw, 2.6rem);
		line-height: 1.05;
		overflow-wrap: anywhere;
	}
	.line {
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.sandbox {
		margin: 1rem auto;
		padding: 2.4rem 1rem;
		border-radius: var(--radius);
		border: 1px dashed var(--muted);
		color: var(--muted);
	}
	.villages {
		margin: 1rem 0 0;
		padding: 0;
		list-style: none;
	}
	.villages li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	.primary {
		margin-top: 1rem;
		background: var(--amber);
		border-color: var(--amber);
		color: var(--ink);
	}
	.error {
		color: var(--red);
	}
</style>
