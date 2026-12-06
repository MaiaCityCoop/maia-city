<script lang="ts">
	import { onMount } from 'svelte';
	import { API_URL, authClient, ENV_NAME } from './api';

	type Key = { id: string; name: string | null; start: string | null; createdAt: Date | string };
	let keys = $state<Key[]>([]);
	let name = $state('Claude');
	let created = $state<string | null>(null);
	let error = $state<string | null>(null);

	const mcpUrl = `${API_URL}/mcp`;
	const config = $derived(
		created
			? `claude mcp add --transport http maia-${ENV_NAME} ${mcpUrl} --header "Authorization: Bearer ${created}"`
			: ''
	);

	async function load() {
		const res = await authClient.apiKey.list();
		if (res.error) error = res.error.message ?? 'Could not load keys';
		else
			keys = (res.data as unknown as { apiKeys?: Key[] }).apiKeys ?? (res.data as unknown as Key[]);
	}

	async function create() {
		error = null;
		const res = await authClient.apiKey.create({ name: name.trim() || 'Agent' });
		if (res.error) error = res.error.message ?? 'Could not create key';
		else {
			created = res.data.key;
			await load();
		}
	}

	async function remove(id: string) {
		const res = await authClient.apiKey.delete({ keyId: id });
		if (res.error) error = res.error.message ?? 'Could not delete key';
		await load();
	}

	onMount(load);
</script>

<section>
	<p class="hint">
		An agent key lets an AI agent (for example a Claude session) use the MCP server as <strong>
			you
		</strong>, with your role in each environment. Keys belong to your live account and work
		everywhere.
	</p>

	<form
		onsubmit={(e) => {
			e.preventDefault();
			create();
		}}
	>
		<input bind:value={name} maxlength="40" aria-label="Key name" />
		<button type="submit">Create agent key</button>
	</form>

	{#if created}
		<div class="created">
			<p>Copy it now, it is shown only once. Add this environment's MCP to Claude Code:</p>
			<pre>{config}</pre>
		</div>
	{/if}
	{#if error}<p class="error" role="alert">{error}</p>{/if}

	<table>
		<thead><tr><th>Name</th><th>Key</th><th></th></tr></thead>
		<tbody>
			{#each keys as k (k.id)}
				<tr>
					<td>{k.name}</td>
					<td><code>{k.start}…</code></td>
					<td><button onclick={() => remove(k.id)}>Revoke</button></td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="hint">MCP endpoint here: <code>{mcpUrl}</code></p>
</section>

<style>
	.hint {
		color: #a0a4ae;
	}
	form {
		display: flex;
		gap: 0.5rem;
		margin: 1rem 0;
	}
	.created {
		background: #171a21;
		border: 1px solid #262a33;
		border-radius: 10px;
		padding: 0.8rem 1rem;
	}
	pre {
		white-space: pre-wrap;
		word-break: break-all;
		font-size: 0.8rem;
	}
	.error {
		color: #ff7a7a;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		margin-top: 1rem;
	}
	th,
	td {
		text-align: left;
		padding: 0.5rem;
		border-bottom: 1px solid #262a33;
	}
</style>
