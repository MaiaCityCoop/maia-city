<script lang="ts">
	// I-11: the one human step before live. The release waiting in Proposal is signed with the
	// person's passkey; it then goes live by itself. A deliberate write control: a button, no
	// input field (G-5). Admins only; the API refuses agents.
	import { startAuthentication } from '@simplewebauthn/browser';
	import { onMount } from 'svelte';
	import { op } from './intents.svelte';

	type Release = {
		id: string;
		name: string;
		next_sha: string;
		intents: { id: string; name: string; title: string }[];
	};

	let release = $state<Release | null>(null);
	let busy = $state(false);
	let note = $state<string | null>(null);

	async function load() {
		release = await op<Release | null>('release.pending').catch(() => null);
	}

	async function signIt() {
		if (!release) return;
		busy = true;
		note = null;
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
			note = e instanceof Error ? e.message : String(e);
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
{#if note}<p class="note" role="status">{note}</p>{/if}

<style>
	.sign {
		margin-left: auto;
		font: inherit;
		font-size: 0.75rem;
		padding: 0.2rem 0.6rem;
		border-radius: 999px;
		border: 1px solid currentColor;
		background: transparent;
		color: var(--accent, inherit);
		cursor: pointer;
	}
	.sign:disabled {
		opacity: 0.6;
		cursor: wait;
	}
	.note {
		font-size: 0.75rem;
		margin: 0.25rem 0;
	}
</style>
