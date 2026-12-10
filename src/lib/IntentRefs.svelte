<script lang="ts">
	// I-327 (I-312 slice 2): a list of intents that point somewhere (I-88: the intents that name
	// this one; I-56: the intents that wait for a person), each a button that opens the intent.
	let {
		refs,
		onIntent,
		empty
	}: {
		refs: { id: string; name: string; title: string }[];
		onIntent: (name: string) => void;
		/** What the list says when it has no intent; nothing is drawn without it. */
		empty?: string;
	} = $props();
</script>

{#if refs.length || empty}
	<ul class="list refs">
		{#each refs as r (r.id)}
			<li>
				<button class="ghost ref" onclick={() => onIntent(r.name)}>
					<span class="name">{r.name}</span>
					{r.title}
				</button>
			</li>
		{:else}
			<li class="empty">{empty}</li>
		{/each}
	</ul>
{/if}

<style>
	.refs {
		display: grid;
		gap: var(--space-1);
	}
	.ref {
		width: 100%;
		padding: var(--space-1) var(--space-2);
		font-size: var(--text-sm);
		color: var(--ink);
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: 600;
		margin-right: var(--space-1);
	}
</style>
