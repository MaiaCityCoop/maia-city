// Agent instructions from live (I-13): what every MCP session is told on connect, built from
// the active global gates. Guidelines are included in full; measured gates only by a pointer.
// Changing a gate changes the next session's instructions; nothing else holds the rules.
import { config } from './config';
import type { Adapters } from './adapters';
import type { User } from './identity';

const MAX = 20_000;

type GlobalGate = {
	seq: string;
	title: string;
	description: string;
	source_hash: string;
};

export async function buildInstructions(adapters: Adapters, user: User): Promise<string> {
	// Measured gates are not restated (I-28): CI enforces them and names any that fails.
	const gates = await adapters.db.query<GlobalGate>(
		`SELECT g.seq, g.title, g.description, d.source_hash
		 FROM gate g JOIN gate_def d ON d.gate_id = g.id AND d.def_hash = g.def_hash
		 WHERE g.state = 'active' AND g.scope = 'global' AND d.runner IN ('review', 'manual')
		 ORDER BY g.seq`
	);
	const guidelines: string[] = [];
	for (const g of gates) {
		// A missing blob falls back to the gate's description.
		const bytes = await adapters.files.get(`blobs/${g.source_hash}`).catch(() => null);
		const text = bytes ? new TextDecoder().decode(bytes).trim() : g.description;
		guidelines.push(`### G-${g.seq} ${g.title}\n\n${text}`);
	}
	const text = [
		`# Maia City (${config.env})`,
		`You are ${user.name} (${user.role}). These rules come from live's global gates and win over the repository.`,
		[
			'- `search` finds operations; `execute` runs them. Every query and change is an operation.',
			'- Every piece of work is an intent: read it with `intent.get` first, and claim it with `intent.claim` before your first edit, an idea too.',
			'- While you hold a claim, every `execute` renews its lease and answers the messages the board left for it under `board`, each once.',
			'- Gates are the spec. Measured gates run on every change; `gate.list` shows them.'
		].join('\n'),
		guidelines.length ? `## Guidelines\n\n${guidelines.join('\n\n')}` : ''
	]
		.filter(Boolean)
		.join('\n\n');
	return text.length > MAX ? `${text.slice(0, MAX - 40)}\n\n(Instructions truncated.)` : text;
}
