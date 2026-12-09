<script lang="ts">
	// I-189: who made a resource, in order: each account it came from and the identity behind it,
	// which opens on the Identities page.
	import { PLATFORM_LABEL, type Platform } from './accounts';

	export type Author = {
		account_id: string;
		platform: Platform;
		handle: string;
		identity_id: string;
		name: string;
	};

	let { authors, onIdentity }: { authors: Author[]; onIdentity: (id: string) => void } = $props();
</script>

{#if authors.length}
	<section class="card">
		<h3 class="eyebrow">{authors.length === 1 ? 'Author' : 'Authors'}</h3>
		<ul>
			{#each authors as a (a.account_id)}
				<li>
					<button class="ref" onclick={() => onIdentity(a.identity_id)}>
						<span class="tag">{PLATFORM_LABEL[a.platform] ?? a.platform}</span>{a.name}
						<span class="in">{a.handle}</span>
					</button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.ref {
		all: unset;
		cursor: pointer;
		display: block;
		padding: 0.35rem 0;
		font-size: 0.88rem;
		color: var(--ink);
		overflow-wrap: anywhere;
	}
	.ref:hover {
		text-decoration: underline;
	}
	.tag {
		font-size: 0.62rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--muted);
		margin-right: 0.45rem;
	}
	.in {
		color: var(--muted);
		font-size: 0.78rem;
		margin-left: 0.35rem;
	}
</style>
