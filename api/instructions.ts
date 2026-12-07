// Agent instructions from live (I-13): what every MCP session is told on connect, built from
// the active global gates. Guidelines are included in full; measured gates as one line each.
// Changing a gate changes the next session's instructions; nothing else holds the rules.
import { config } from './config';
import type { Adapters } from './adapters';
import type { User } from './identity';

const MAX = 20_000;

type GlobalGate = {
	seq: string;
	title: string;
	description: string;
	runner: string;
	rule: string;
	source_hash: string;
};

export async function buildInstructions(adapters: Adapters, user: User): Promise<string> {
	const gates = await adapters.db.query<GlobalGate>(
		`SELECT g.seq, g.title, g.description, d.runner, d.rule, d.source_hash
		 FROM gate g JOIN gate_def d ON d.def_hash = g.def_hash
		 WHERE g.state = 'active' AND g.scope = 'global' ORDER BY g.seq`
	);
	const guidelines: string[] = [];
	const measured: string[] = [];
	for (const g of gates) {
		if (g.runner === 'review' || g.runner === 'manual') {
			const bytes = await adapters.files.get(`blobs/${g.source_hash}`).catch(() => null);
			const text = bytes ? new TextDecoder().decode(bytes).trim() : g.description;
			guidelines.push(`### G-${g.seq} ${g.title}\n\n${text}`);
		} else
			measured.push(`- G-${g.seq} ${g.title} (${g.runner}, value ${g.rule}): ${g.description}`);
	}
	const text = [
		`# Maia City (${config.env})`,
		`You are connected as ${user.name} (role ${user.role}). These instructions come from the active global gates on live; they are the project's rules. When they and a file in the repository disagree, these win.`,
		`## How to work here`,
		[
			'- Two tools: `search` finds the operations (name, role, input schema); `execute` runs a list of them in order. Every query and change is an operation; there is no other way in.',
			'- Every piece of work is an intent. Read it with `intent.get` before working; it holds the goal, research, todos, gates and the trace.',
			'- Gates are the spec. Each intent requires its own gates; the global gates below apply to every intent. CI measures them and the judge on live decides.'
		].join('\n'),
		guidelines.length ? `## Guidelines (global gates)\n\n${guidelines.join('\n\n')}` : '',
		measured.length ? `## Measured on every change (global gates)\n\n${measured.join('\n')}` : ''
	]
		.filter(Boolean)
		.join('\n\n');
	return text.length > MAX ? `${text.slice(0, MAX - 40)}\n\n(Instructions truncated.)` : text;
}
