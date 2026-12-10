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
			// I-272: what the signer reviews, per intent: its intent, not its diff.
			principles?: string | null;
			gates: {
				name: string;
				title: string;
				change: 'new' | 'changed' | 'retired';
				rule?: string | null;
				prev_rule?: string | null;
				loosens?: boolean;
			}[];
			areas?: string[] | null;
			quiet?: boolean;
			numbers?: { fix_rounds: number; reverts: number; idea_to_proposal_s: number };
		}[];
	};

	/** The rule a gate change sets, against the one it replaces. */
	const ruleText = (g: Release['intents'][number]['gates'][number]) =>
		g.change === 'retired'
			? `was ${g.prev_rule ?? '?'}`
			: g.prev_rule && g.prev_rule !== g.rule
				? `${g.prev_rule} to ${g.rule}`
				: (g.rule ?? '');

	const days = (s: number) =>
		s < 86400 ? `${Math.max(1, Math.round(s / 3600))} h` : `${Math.round(s / 86400)} d`;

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
<!-- I-272: signing reviews intents, not diffs. Per intent: its First principles, its gate changes
     with their rules (a loosening loud), the risky areas its merge touched and its numbers. I-14:
     the gate changes are part of what the signature covers; the diff stays one click away. -->
{#if release}
	<ul class="review" aria-label="What this release carries">
		{#each release.intents as i (i.id)}
			<li>
				<details open={!i.quiet}>
					<summary>
						<b>{i.name}</b>
						{i.title}
						{#if i.quiet}<span class="tag">quiet: tests and gates only</span>{/if}
						{#if i.gates.some((g) => g.loosens)}<span class="tag loud">loosens a gate</span>{/if}
					</summary>
					{#if i.principles}<p class="principles">{i.principles}</p>{/if}
					{#if i.gates.length}
						<ul class="gates" aria-label={`Gate changes by ${i.name}`}>
							{#each i.gates as g (g.name)}
								<li title={g.title} class:loud={g.loosens}>
									{g.name}
									{g.change}
									{ruleText(g)}
									{#if g.loosens}<strong>loosens</strong>{/if}
								</li>
							{/each}
						</ul>
					{/if}
					<p class="meta">
						{#if i.areas == null}areas unknown{:else if i.areas.length}touches {i.areas.join(
								', '
							)}{:else}no risky area{/if}
						{#if i.numbers}
							· {i.numbers.fix_rounds} fix rounds · {i.numbers.reverts} reverts · {days(
								i.numbers.idea_to_proposal_s
							)} from idea{/if}
						{#if i.pr_number}
							· <a href={`${REPO}/pull/${i.pr_number}/files`} target="_blank">diff</a>{/if}
					</p>
				</details>
			</li>
		{/each}
	</ul>
{/if}
{#if note}<p class="note" role="status">{note}</p>{/if}
{#if failed}<p class="note" role="alert">{failed}</p>{/if}

<style>
	.review {
		list-style: none;
		margin: 0.35rem 0 0;
		padding: 0;
		font-size: 0.75rem;
	}
	.review > li + li {
		margin-top: 0.3rem;
	}
	summary {
		cursor: pointer;
	}
	.principles {
		margin: 0.2rem 0;
		white-space: pre-line;
	}
	.gates {
		margin: 0.2rem 0;
		padding-left: 1rem;
		font-size: 0.7rem;
	}
	.meta {
		margin: 0.2rem 0 0;
		color: var(--muted);
		font-size: 0.7rem;
	}
	.tag {
		margin-left: 0.3rem;
		color: var(--muted);
		font-size: 0.7rem;
	}
	.loud {
		color: var(--red);
		font-weight: 700;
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
