<script lang="ts">
	// I-135: your membership, self-served here: subscribe, see where it stands, cancel at the end of
	// the period or keep it, change plan, and what you paid for with its invoice. Buttons
	// only (G-5); Polar is reached only through the billing.* ops, never its portal.
	import { action, op } from './data.svelte';
	import * as b from './billing-view';

	let { onGame, onJourney }: { onGame: () => void; onJourney: () => void } = $props();

	let m = $state<b.Membership | null>(null);
	/** I-159: where you stand in the onboarding; paying waits for level 3. */
	let onboarding = $state<b.Onboarding | null>(null);
	const step = $derived(onboarding && b.nextStep(onboarding, new Date()));
	let orders = $state<b.Order[]>([]);
	// I-329: the loads and each change are actions (data.svelte.ts); the page shows the last error.
	const load = action(() =>
		Promise.all([
			op<b.Membership>('billing.membership').then((r) => (m = r)),
			op<b.Onboarding>('onboarding.status').then((r) => (onboarding = r))
		])
	);
	/** Orders live in Polar; where it is not set up they are simply left out. */
	const loadOrders = () =>
		op<{ orders: b.Order[] }>('billing.orders').then(
			(r) => (orders = r.orders),
			() => {}
		);
	$effect(() => {
		load.run();
		loadOrders();
	});

	const change = action(async (a: b.Action) => {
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
	});
	const act = (a: b.Action) => change.run(a);
	const busy = $derived(change.busy);

	const invoice = action(async (order: string) => {
		const { url } = await op<{ url: string }>('billing.invoice', { order });
		open(url, '_blank', 'noopener');
	});
	const download = (order: string) => invoice.run(order);
	const error = $derived(change.error ?? invoice.error ?? load.error);

	const label = (a: b.Action) =>
		a.kind === 'subscribe'
			? `Become a citizen: ${b.money(a.plan.amount, a.plan.currency, a.plan.interval)}`
			: a.kind === 'cancel'
				? 'Cancel at the end of the period'
				: a.kind === 'resume'
					? 'Keep my membership'
					: `Change to ${a.plan.name}`;
</script>

<section class="membership card" aria-label="Membership">
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	{#if m}
		<h2 class="text-2xl">{b.standing(m)}</h2>
		{#if m.subscription?.amount != null && m.subscription.currency}
			<p class="meta text-sm">
				{m.subscription.product} ·
				{b.money(m.subscription.amount, m.subscription.currency, m.subscription.interval)}
			</p>
		{/if}
		{#if !m.citizen && step}
			<!-- I-159: your level and the one step before you can pay. -->
			<p class="meta text-sm">Level {step.level}. {step.text}</p>
		{/if}
		<div class="actions">
			<!-- I-136: a citizen goes on to the game. -->
			{#if m.citizen}
				<button type="button" class="primary" onclick={onGame}>Open the game</button>
			{/if}
			{#if !m.citizen && step && !step.canPay}
				<button type="button" class="primary" onclick={onJourney}>Your journey</button>
			{/if}
			{#each b.actions(m, !!step?.canPay) as a (a.kind + ('plan' in a ? a.plan.id : ''))}
				<button
					type="button"
					class:primary={a.kind === 'subscribe'}
					disabled={busy}
					onclick={() => act(a)}
				>
					{label(a)}
				</button>
			{/each}
		</div>
	{:else if !error}
		<p class="empty" role="status">Loading…</p>
	{/if}
</section>

{#if orders.length}
	<section class="part card" aria-label="Payments">
		<h3 class="eyebrow">Payments</h3>
		<ul>
			{#each orders as o (o.id)}
				<li>
					<span>{b.orderLine(o)}</span>
					{#if o.invoice}
						<button type="button" class="text-sm" onclick={() => download(o.id)}>Invoice</button>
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
	}
	.membership {
		margin-top: 1.5rem;
	}
	h2 {
		margin: 0.3rem 0 0.4rem;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.meta {
		color: var(--muted);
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
</style>
