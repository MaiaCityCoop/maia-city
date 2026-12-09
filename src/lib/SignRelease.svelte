<script lang="ts">
	import { errorText } from './error-text';
	// I-11: the one human step before live. The release waiting in Proposal is signed with the
	// person's passkey; it then goes live by itself. A deliberate write control: a button, no
	// input field (G-5). Admins only; the API refuses agents.
	import { startAuthentication } from '@simplewebauthn/browser';
	import { onMount } from 'svelte';
	import { op, REPO } from './intents.svelte';

	type Release = {
		id: string;
		name: string;
		next_sha: string;
		intents: {
			id: string;
			name: string;
			title: string;
			pr_number: number | null;
			gates: { name: string; title: string; change: 'new' | 'changed' | 'retired' }[];
		}[];
	};

	let release = $state<Release | null>(null);
	let busy = $state(false);
	let note = $state<string | null>(null);
	let failed = $state<string | null>(null);

	async function load() {
		release = await op<Release | null>('release.pending').catch((e) => {
			failed = errorText(e);
			return null;
		});
	}

	async function signIt() {
		if (!release) return;
		busy = true;
		note = null;
		failed = null;
		try {
			const options = await op<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
				'release.challenge',
				{ release: release.id }
			);
			const response = await startAuthentication({ optionsJSON: options });
			const done = await op<{ signed_by: string }>('release.sign', {
				release: release.id,
				response
			});
			note = `Signed by ${done.signed_by}. It goes live by itself.`;
			await load();
		} catch (e) {
			failed = errorText(e);
		} finally {
			busy = false;
		}
	}

	onMount(load);
</script>

{#if release}
	<button
		class="sign"
		disabled={busy}
		title={`${release.name}: next ${release.next_sha.slice(0, 7)}, ${release.intents.map((i) => i.name).join(', ')}`}
		onclick={signIt}
	>
		{busy ? 'Signing...' : `Sign ${release.intents.length} for live`}
	</button>
{/if}
<!-- I-14: what the signature also covers; the test diff is in the intent's PR. -->
{#if release?.intents.some((i) => i.gates.length)}
	<ul class="gates" aria-label="Gate changes in this release">
		{#each release.intents as i (i.id)}
			{#each i.gates as g (g.name)}
				<li title={g.title}>
					{g.name}
					{g.change} by {i.name}
					{#if i.pr_number}<a href={`${REPO}/pull/${i.pr_number}/files`} target="_blank">
							diff
						</a>{/if}
				</li>
			{/each}
		{/each}
	</ul>
{/if}
{#if note}<p class="note" role="status">{note}</p>{/if}
{#if failed}<p class="note" role="alert">{failed}</p>{/if}

<style>
	.gates {
		margin: 0.35rem 0 0;
		padding-left: 1rem;
		font-size: 0.7rem;
	}
	/* I-77: brand yellow, the column's full width, one line. */
	.sign {
		display: block;
		width: 100%;
		box-sizing: border-box;
		font: inherit;
		font-size: 0.85rem;
		font-weight: 700;
		padding: 0.55rem 0.8rem;
		border-radius: 10px;
		border: 0;
		background: var(--amber);
		color: var(--amber-ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		cursor: pointer;
		box-shadow: var(--shadow);
	}
	.sign:hover {
		filter: brightness(1.05);
	}
	.sign:disabled {
		opacity: 0.6;
		cursor: wait;
	}
	/* I-77: the signed state takes the same full-width slot as the button. */
	.note {
		display: block;
		width: 100%;
		box-sizing: border-box;
		margin: 0.35rem 0 0;
		padding: 0.45rem 0.8rem;
		border-radius: 10px;
		background: color-mix(in srgb, var(--amber) 22%, var(--card));
		color: var(--ink);
		font-size: 0.8rem;
	}
</style>
