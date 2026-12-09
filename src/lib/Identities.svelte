<script lang="ts">
	// I-189: every identity (human, agent, coop) with the accounts it speaks from, and what it
	// authored. Read-only like every view (G-5): linking an account, merging two identities or
	// splitting one off is asked of avenMAIA, who runs identity.link, identity.merge, identity.move.
	import { onMount } from 'svelte';
	import BackButton from './BackButton.svelte';
	import { errorText } from './error-text';
	import { op, since, subtypeLabel } from './intents.svelte';
	import { KIND_LABEL, KINDS, PLATFORM_LABEL, type IdentityKind, type Platform } from './accounts';

	let {
		identity,
		onOpen,
		onClose,
		onResource
	}: {
		identity: string | null;
		onOpen: (id: string) => void;
		onClose: () => void;
		onResource: (id: string) => void;
	} = $props();

	type Account = {
		id: string;
		platform: Platform;
		handle: string;
		url: string | null;
		source: string;
	};
	type Identity = {
		id: string;
		kind: IdentityKind | null;
		name: string;
		note: string;
		created_at: string;
		accounts: Account[];
		authored: number;
		member_id: string | null;
	};
	type Full = Identity & {
		resources: {
			id: string;
			kind: string;
			subtype: string | null;
			title: string;
			created_at: string;
			platform: Platform;
			handle: string;
		}[];
	};
	type Filter = IdentityKind | 'unclassified' | 'all';

	let all = $state<Identity[]>([]);
	let one = $state<Full | null>(null);
	let loaded = $state(false);
	let error = $state<string | null>(null);
	let filter = $state<Filter>('all');

	const FILTERS: { key: Filter; label: string }[] = [
		{ key: 'all', label: 'All' },
		...KINDS.map((k) => ({ key: k, label: `${KIND_LABEL[k]}s` })),
		{ key: 'unclassified', label: 'Unclassified' }
	];
	const matches = (i: Identity, f: Filter) =>
		f === 'all' || (f === 'unclassified' ? !i.kind : i.kind === f);
	const shown = $derived(all.filter((i) => matches(i, filter)));
	const kindOf = (i: Identity) => (i.kind ? KIND_LABEL[i.kind] : 'Unclassified');
	const platform = (a: Account) => PLATFORM_LABEL[a.platform] ?? a.platform;

	onMount(async () => {
		try {
			if (identity) one = await op<Full>('identity.get', { id: identity });
			else all = await op<Identity[]>('identity.list', {});
		} catch (e) {
			error = errorText(e);
		} finally {
			loaded = true;
		}
	});
</script>

{#snippet accounts(list: Account[])}
	<ul class="accounts">
		{#each list as a (a.id)}
			<li>
				{#if a.url}
					<a class="account" href={a.url} target="_blank" rel="noopener noreferrer">
						<span class="platform">{platform(a)}</span>{a.handle}
					</a>
				{:else}
					<span class="account"><span class="platform">{platform(a)}</span>{a.handle}</span>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if identity}
	<BackButton to="identities" onclick={onClose} />
	{#if one}
		<section class="head">
			<p class="eyebrow">
				{kindOf(one)}{#if one.member_id}
					· member{/if} · since {since(one.created_at)} ago
			</p>
			<h2>{one.name}</h2>
			{#if one.note}<p class="note">{one.note}</p>{/if}
		</section>
		<section class="card">
			<h3 class="eyebrow">Accounts</h3>
			{@render accounts(one.accounts)}
		</section>
		<section class="card">
			<h3 class="eyebrow">Authored</h3>
			<ul class="authored">
				{#each one.resources as r (r.id)}
					<li>
						<button class="ref" onclick={() => onResource(r.id)}>
							<span class="tag">{r.subtype ? subtypeLabel(r.subtype) : r.kind}</span>{r.title}
							<span class="via">via {PLATFORM_LABEL[r.platform] ?? r.platform}</span>
						</button>
					</li>
				{:else}
					<li class="empty">Nothing yet.</li>
				{/each}
			</ul>
		</section>
		<p class="hint">
			Ask avenMAIA to link another account, merge this identity with another or split an account
			off.
		</p>
	{:else if loaded && !error}
		<p class="empty">Not found.</p>
	{:else if !error}
		<p class="empty">Loading...</p>
	{/if}
{:else}
	<p class="hint">
		Every author a resource can name: people, agents and coops, each with the accounts it speaks
		from. Ask avenMAIA to add one, link an account, or merge two that are the same.
	</p>
	<div class="filters" role="group" aria-label="Filter identities">
		{#each FILTERS as f (f.key)}
			<button class="chip" class:on={filter === f.key} onclick={() => (filter = f.key)}>
				{f.label} <span>{all.filter((i) => matches(i, f.key)).length}</span>
			</button>
		{/each}
	</div>
	<ul class="identities">
		{#each shown as i (i.id)}
			<li class="identity">
				<button class="who" onclick={() => onOpen(i.id)}>
					<strong>{i.name}</strong>
					<span class="tag" class:unclassified={!i.kind}>{kindOf(i)}</span>
					{#if i.member_id}<span class="tag">member</span>{/if}
					{#if i.authored}<span class="count">{i.authored} authored</span>{/if}
				</button>
				{@render accounts(i.accounts)}
			</li>
		{:else}
			{#if loaded}<li class="empty">No identities here.</li>{/if}
		{/each}
	</ul>
{/if}

<style>
	.hint,
	.note,
	.empty,
	.count,
	.via {
		color: var(--muted);
	}
	.error {
		color: var(--red);
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-bottom: 0.9rem;
	}
	.chip {
		font-size: 0.8rem;
	}
	.chip span {
		color: var(--muted);
		margin-left: 0.2rem;
	}
	.chip.on {
		background: var(--navy);
		border-color: var(--navy);
		color: var(--navy-ink);
	}
	.chip.on span {
		color: rgb(244 238 226 / 70%);
	}
	.identities,
	.accounts,
	.authored {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.identity {
		padding: 0.8rem 0;
		border-bottom: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	.who {
		all: unset;
		cursor: pointer;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}
	.who:focus-visible {
		outline: 2px solid var(--navy);
		outline-offset: 2px;
	}
	.tag {
		font-size: 0.75rem;
		color: var(--muted);
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 0.05rem 0.5rem;
		margin-right: 0.35rem;
	}
	.tag.unclassified {
		border-style: dashed;
	}
	.count {
		font-size: 0.85rem;
	}
	.accounts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-top: 0.45rem;
	}
	.account {
		display: inline-flex;
		align-items: baseline;
		gap: 0.35rem;
		font-size: 0.85rem;
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 0.2rem 0.5rem;
		color: inherit;
		text-decoration: none;
	}
	a.account:hover {
		border-color: var(--navy);
	}
	.platform {
		color: var(--muted);
		font-size: 0.75rem;
	}
	.head h2 {
		margin: 0.2rem 0 0.4rem;
		overflow-wrap: anywhere;
	}
	.card {
		margin: 1rem 0;
	}
	.authored li {
		padding: 0.35rem 0;
	}
	.ref {
		all: unset;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.ref:focus-visible {
		outline: 2px solid var(--navy);
		outline-offset: 2px;
	}
	.via {
		font-size: 0.8rem;
		margin-left: 0.35rem;
	}
</style>
