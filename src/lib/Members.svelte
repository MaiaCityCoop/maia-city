<script lang="ts">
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
	};
	let data = $state<{ env: string; isAccountSystem: boolean; members: Member[] } | null>(null);
	let error = $state<string | null>(null);

	async function load() {
		try {
			data = await apiJson('/api/members');
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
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
			error = e instanceof Error ? e.message : String(e);
		}
	}

	/** I-41: on live this deletes the account; elsewhere only its entry here. */
	async function remove(m: Member) {
		if (!data) return;
		const what = data.isAccountSystem
			? `Delete the account "${m.name}"? Its sessions and passkeys go with it; this cannot be undone.`
			: `Remove "${m.name}" from ${data.env}? They come back here if they use ${data.env} again.`;
		if (!confirm(what)) return;
		error = null;
		try {
			await apiJson(`/api/members/${m.id}`, { method: 'DELETE' });
			await load();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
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
		<thead><tr><th>Name</th><th>Live role</th><th>Role here</th><th></th></tr></thead>
		<tbody>
			{#each data.members as m (m.id)}
				<tr>
					<td>
						{m.name}{#if m.id === me.id}
							(you){/if}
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
					<td>
						{#if m.id !== me.id}
							<button class="remove" onclick={() => remove(m)}>
								{data.isAccountSystem ? 'Delete account' : 'Remove'}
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
	.remove {
		color: var(--red);
	}
	select {
		background: var(--card-2);
		color: inherit;
		border: 1px solid var(--line);
		border-radius: 6px;
		padding: 0.3rem;
	}
</style>
