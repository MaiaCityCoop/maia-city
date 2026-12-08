<script lang="ts">
	// I-165: the admin Members page. Its two controls, the Invite button and the role select, are
	// Samuel's explicit exception to the agent-driven UI (G-5); both only call ops.
	import { errorText } from './error-text';
	import { onMount } from 'svelte';
	import type { Me, Role } from './api';
	import { op } from './intents.svelte';

	let { me }: { me: Me } = $props();

	type Stage = 'traveler' | 'verified' | 'invited' | 'citizen' | 'villager';
	type Member = {
		id: string;
		name: string;
		email: string | null;
		live_role: Role;
		override: Role | null;
		role: Role;
		last_seen: string | null;
		stage: Stage;
		invite_expires_at: string | null;
		citizen: boolean;
		/** I-159: paying without having finished the onboarding, which is not citizenship. */
		paid_incomplete: boolean;
	};
	let data = $state<{ env: string; isAccountSystem: boolean; members: Member[] } | null>(null);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);

	const adminCount = $derived(data?.members.filter((m) => m.role === 'admin').length ?? 0);

	async function load() {
		try {
			data = await op('members.list');
		} catch (e) {
			error = errorText(e);
		}
	}

	async function act(id: string, run: () => Promise<unknown>) {
		error = null;
		busy = id;
		try {
			await run();
			await load();
		} catch (e) {
			error = errorText(e);
			await load();
		} finally {
			busy = null;
		}
	}

	const setRole = (id: string, value: string) =>
		act(id, () => op('members.set_role', { id, role: value === 'inherit' ? null : value }));
	const invite = (id: string) => act(id, () => op('onboarding.invite', { user: id }));

	/** The stage as the onboarding names it, an open invite with the time it has left. */
	function level(m: Member) {
		if (m.stage === 'invited' && m.invite_expires_at) {
			const h = Math.max(0, Math.round((Date.parse(m.invite_expires_at) - Date.now()) / 3.6e6));
			return `invited, ${h} h left`;
		}
		return {
			traveler: 'traveler',
			verified: 'email',
			invited: 'invited',
			citizen: 'citizen',
			villager: 'village'
		}[m.stage];
	}

	/** Why the role select is off, or null when it may change. */
	function locked(m: Member) {
		if (m.id === me.id) return 'Your own role is changed by another admin.';
		if (m.role === 'admin' && adminCount <= 1)
			return 'The last admin: make someone else admin first.';
		return null;
	}

	/** Invite: only someone with a verified email who is not yet a citizen, invited or you. */
	const invitable = (m: Member) =>
		m.id !== me.id && !m.citizen && m.stage !== 'invited' && m.stage !== 'villager';

	onMount(load);
</script>

{#if data}
	<p class="hint">
		{#if data.isAccountSystem}
			Every account, with its <strong>live</strong> role, the default in every environment.
		{:else}
			Roles in <strong>{data.env}</strong> only. "inherit" uses the account's live role.
		{/if}
	</p>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<table>
		<thead>
			<tr><th>Name</th><th>Level</th><th>Live role</th><th>Role here</th><th></th></tr>
		</thead>
		<tbody>
			{#each data.members as m (m.id)}
				{@const why = locked(m)}
				<tr>
					<td>
						{m.name}{#if m.id === me.id}
							(you){/if}
						{#if m.paid_incomplete}<span class="tag warn">paid, onboarding incomplete</span>{/if}
					</td>
					<td>{level(m)}</td>
					<td>{m.live_role}</td>
					<td>
						<select
							aria-label="Role for {m.name}"
							title={why ?? undefined}
							disabled={!!why || busy === m.id}
							value={data.isAccountSystem ? m.live_role : (m.override ?? 'inherit')}
							onchange={(e) => setRole(m.id, e.currentTarget.value)}
						>
							{#if !data.isAccountSystem}<option value="inherit">
									inherit ({m.live_role})
								</option>{/if}
							<option value="admin">admin</option>
							<option value="traveler">traveler</option>
						</select>
						{#if why && m.id !== me.id}<span class="tag">last admin</span>{/if}
					</td>
					<td>
						{#if invitable(m)}
							<button
								disabled={!m.email || busy === m.id}
								title={m.email ? `Invite ${m.name} to level 3 (24 hours)` : 'No verified email yet'}
								onclick={() => invite(m.id)}
							>
								Invite
							</button>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else if error}
	<p class="error" role="alert">{error}</p>
{:else}
	<p>Loading…</p>
{/if}

<style>
	.tag {
		margin-left: 0.4rem;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.tag.warn {
		color: var(--red, #b42318);
	}
	.hint {
		color: var(--muted);
	}
	.error {
		color: var(--red);
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th,
	td {
		text-align: left;
		padding: 0.5rem;
		border-bottom: 1px solid var(--line);
	}
	select,
	button {
		background: var(--card-2);
		color: inherit;
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 0.3rem;
	}
</style>
