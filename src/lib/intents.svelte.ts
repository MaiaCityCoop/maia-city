import { apiJson } from './api';
import { subscribeLive, type LiveHandle, type LiveStatus, type LiveSubscription } from './live';

export const STATES = [
	'idea',
	'defined',
	'working',
	'merged',
	'testing',
	'proposal',
	'live'
] as const;
export type State = (typeof STATES)[number] | 'archived';

export const STATE_LABEL: Record<State, string> = {
	idea: 'Idea',
	defined: 'Defined',
	working: 'Working',
	merged: 'Merged',
	testing: 'Testing',
	proposal: 'Proposal',
	live: 'Live',
	archived: 'Archived'
};

/** What each stage means, in a line. */
export const STATE_HINT: Record<State, string> = {
	idea: 'Captured, not yet defined.',
	defined: 'Goal and gates written and signed.',
	working: 'Claimed by an agent, on its own branch.',
	merged: 'Integrated into main.',
	testing: 'On next, tested with real data.',
	proposal: 'Tested, waiting for a passkey signature.',
	live: 'Released to everyone.',
	archived: 'Dropped, kept for the record.'
};

export type IntentCard = {
	id: string;
	seq: number;
	title: string;
	description: string;
	state: State;
	position: number;
	branch: string | null;
	pr_number: number | null;
	updated_at: string;
	state_since: string;
};

export type Todo = { id: string; title: string; done: boolean };
export type Resource = {
	id: string;
	kind: string;
	title: string;
	note: string;
	url: string | null;
	blob_hash: string | null;
	target_id: string | null;
	blob_size: number | null;
	blob_type: string | null;
};
export type Trace = {
	id: string;
	kind: string;
	what: string;
	why: string;
	detail: string;
	outcome: 'ok' | 'fail' | 'open';
	evidence: string[];
	session: string | null;
	actor: string;
	at: string;
};
export type Gate = {
	id: string;
	name: string;
	title: string;
	description: string;
	runner: string;
	rule: string;
	strength: string;
	scope: 'global' | 'referenced';
	baseline: number | null;
	required: boolean;
	pass: boolean | null;
};
export type IntentDetail = IntentCard & {
	name: string;
	goal: string;
	research: string;
	todos: Todo[];
	resources: Resource[];
	trace: Trace[];
	gates: Gate[];
};

export type Write = { id: string; txid: string };

/** Runs one op through the API (the same ops the MCP offers). */
export const op = <T>(name: string, input: object = {}) =>
	apiJson<T>(`/api/op/${name}`, { method: 'POST', body: JSON.stringify(input) });

/** The intent board as live queries; transport-agnostic (see src/lib/live). */
export class Board {
	intents = $state<IntentCard[]>([]);
	requires = $state<{ from_id: string; to_id: string }[]>([]);
	status = $state<LiveStatus>('connecting');
	error = $state<string | null>(null);

	#subs: LiveSubscription<unknown>[] = [];
	#main?: LiveSubscription<IntentCard>;

	async start() {
		this.#main = await subscribeLive<IntentCard>(() => op<LiveHandle>('intent.live'));
		this.#main.onChange(({ rows, status, error }) => {
			this.intents = rows;
			this.status = status;
			this.error = error;
		});
		const gates = await subscribeLive<{ from_id: string; to_id: string }>(() =>
			op<LiveHandle>('intent.live_gates')
		);
		gates.onChange(({ rows }) => (this.requires = rows));
		this.#subs = [this.#main, gates] as LiveSubscription<unknown>[];
	}

	stop() {
		for (const s of this.#subs) s.close();
	}

	gatesOf(id: string) {
		return this.requires.filter((r) => r.from_id === id).length;
	}
}

/** "3h", "2d": how long ago, compact. */
export function since(iso: string, now = Date.now()) {
	const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
	if (s < 60) return `${Math.floor(s)}s`;
	if (s < 3600) return `${Math.floor(s / 60)}m`;
	if (s < 86400) return `${Math.floor(s / 3600)}h`;
	return `${Math.floor(s / 86400)}d`;
}
