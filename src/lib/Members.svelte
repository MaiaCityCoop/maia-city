<script lang="ts">
	import { errorText } from './error-text';
	import { onMount } from 'svelte';
	import { apiJson, type Me, type Role } from './api';
	import TestUpload from './TestUpload.svelte';

	let { me }: { me: Me } = $props();

	type Member = {
		id: string;
		name: string;
		live_role: Role;
		override: Role | null;
		role: Role;
		last_seen: string;
		citizen: boolean;
		/** I-159: paying without having finished the onboarding, which is not citizenship. */
		paid_incomplete: boolean;
	};
	let data = $state<{ env: string; isAccountSystem: boolean; members: Member[] } | null>(null);
	let error = $state<string | null>(null);

	async function load() {
		try {
			data = await apiJson('/api/members');
		} catch (e) {
			error = errorText(e);
		}
	}

	async function setRole(id: string, value: string) {
		error = null;
		try {
			await apiJson(`/api/members/${id}`, {
				method: 'PATCH',
				body: JSON.stringify({ role: value === 'inherit' ? null : value })
			});
			await load();
		} catch (e) {
			error = errorText(e);
		}
	}

	onMount(load);
</script>

<TestUpload />

{#if data}
	<p class="hint">
		{#if data.isAccountSystem}
			Roles here are each account's <strong>live</strong> role, the default in every environment.
		{:else}
			Roles in <strong>{data.env}</strong> only. "inherit" uses the account's live role.
		{/if}
	</p>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	<table>
		<thead><tr><th>Name</th><th>Live role</th><th>Role here</th></tr></thead>
		<tbody>
			{#each data.members as m (m.id)}
				<tr>
					<td>
						{m.name}{#if m.id === me.id}
							(you){/if}
						{#if m.citizen}<span class="tag">citizen</span>{:else if m.paid_incomplete}<span
								class="tag warn"
							>
								paid, onboarding incomplete
							</span>{/if}
					</td>
					<td>{m.live_role}</td>
					<td>
						<select
							aria-label="Role for {m.name}"
							disabled={m.id === me.id}
							value={data.isAccountSystem ? m.live_role : (m.override ?? 'inherit')}
							onchange={(e) => setRole(m.id, e.currentTarget.value)}
						>
							{#if !data.isAccountSystem}<option value="inherit">
									inherit ({m.live_role})
								</option>{/if}
							<option value="admin">admin</option>
							<option value="traveler">traveler</option>
						</select>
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
	select {
		background: var(--card-2);
		color: inherit;
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 0.3rem;
	}
</style>
