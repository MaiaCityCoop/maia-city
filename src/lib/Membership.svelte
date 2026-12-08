<script lang="ts">
	// I-135: your membership, self-served here: subscribe, see where it stands, cancel at the end of
	// the period or keep it, change plan, and what you paid for with its invoice. Buttons
	// only (G-5); Polar is reached only through the billing.* ops, never its portal.
	import { errorText } from './error-text';
	import { op } from './intents.svelte';
	import * as b from './billing-view';

	let { onGame, onJourney }: { onGame: () => void; onJourney: () => void } = $props();

	let m = $state<b.Membership | null>(null);
	/** I-159: where you stand in the onboarding; paying waits for level 3. */
	let onboarding = $state<b.Onboarding | null>(null);
	const step = $derived(onboarding && b.nextStep(onboarding, new Date()));
	let orders = $state<b.Order[]>([]);
	let error = $state<string | null>(null);
	let busy = $state(false);
	const fail = (e: unknown) => (error = errorText(e));

	const loadMembership = () => op<b.Membership>('billing.membership').then((r) => (m = r), fail);
	/** Orders live in Polar; where it is not set up they are simply left out. */
	const loadOrders = () =>
		op<{ orders: b.Order[] }>('billing.orders').then(
			(r) => (orders = r.orders),
			() => {}
		);
	$effect(() => {
		loadMembership();
		loadOrders();
		op<b.Onboarding>('onboarding.status').then((r) => (onboarding = r), fail);
	});

	async function act(a: b.Action) {
		busy = true;
		error = null;
		try {
			if (a.kind === 'subscribe') {
				const { url } = await op<{ url: string }>('billing.checkout', {
					product: a.plan.id,
					origin: location.origin
				});
				location.assign(url);
				return;
			}
			if (a.kind === 'cancel') m = await op<b.Membership>('billing.cancel');
			if (a.kind === 'resume') m = await op<b.Membership>('billing.resume');
			if (a.kind === 'change')
				m = await op<b.Membership>('billing.change_plan', { product: a.plan.id });
		} catch (e) {
			fail(e);
		} finally {
			busy = false;
		}
	}

	async function download(order: string) {
		try {
			const { url } = await op<{ url: string }>('billing.invoice', { order });
			open(url, '_blank', 'noopener');
		} catch (e) {
			fail(e);
		}
	}

	const label = (a: b.Action) =>
		a.kind === 'subscribe'
			? `Become a citizen: ${b.money(a.plan.amount, a.plan.currency, a.plan.interval)}`
			: a.kind === 'cancel'
				? 'Cancel at the end of the period'
				: a.kind === 'resume'
					? 'Keep my membership'
					: `Change to ${a.plan.name}`;
</script>

<section class="membership" aria-label="Membership">
	<p class="eyebrow">Membership</p>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if m}
		<h2>{b.standing(m)}</h2>
		{#if m.subscription?.amount != null && m.subscription.currency}
			<p class="meta">
				{m.subscription.product} · {b.money(
					m.subscription.amount,
					m.subscription.currency,
					m.subscription.interval
				)}
			</p>
		{/if}
		{#if !m.citizen && step}
			<!-- I-159: your level and the one step before you can pay. -->
			<p class="meta">Level {step.level}. {step.text}</p>
		{/if}
		<div class="actions">
			<!-- I-136: a citizen goes on to the game. -->
			{#if m.citizen}<button class="primary" onclick={onGame}>Open the game</button>{/if}
			{#if !m.citizen && step && !step.canPay}
				<button class="primary" onclick={onJourney}>Your journey</button>
			{/if}
			{#each b.actions(m, !!step?.canPay) as a (a.kind + ('plan' in a ? a.plan.id : ''))}
				<button class:primary={a.kind === 'subscribe'} disabled={busy} onclick={() => act(a)}>
					{label(a)}
				</button>
			{/each}
		</div>
	{:else if !error}
		<p>Loading…</p>
	{/if}
</section>

{#if orders.length}
	<section class="part" aria-label="Payments">
		<h3 class="eyebrow">Payments</h3>
		<ul>
			{#each orders as o (o.id)}
				<li>
					<span>{b.orderLine(o)}</span>
					{#if o.invoice}
						<button class="small" onclick={() => download(o.id)}>Invoice</button>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.membership,
	.part {
		max-width: 40rem;
		margin: 0 auto 0.8rem;
		padding: 1.4rem 1.5rem;
		border-radius: var(--radius);
		background: var(--card);
		box-shadow: var(--shadow);
	}
	.membership {
		margin-top: 1.5rem;
	}
	h2 {
		margin: 0.3rem 0 0.4rem;
		font-size: clamp(1.4rem, 3vw, 1.9rem);
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.meta {
		color: var(--muted);
		font-size: 0.85rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.9rem;
	}
	.primary {
		background: var(--amber);
		border-color: var(--amber);
		color: var(--ink);
	}
	ul {
		list-style: none;
		margin: 0.4rem 0 0;
		padding: 0;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem;
		padding: 0.35rem 0;
		border-top: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	.small {
		font-size: 0.8rem;
	}
	.error {
		color: var(--red);
	}
</style>
