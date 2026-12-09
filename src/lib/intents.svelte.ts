import { apiJson } from './api';
import { subscribeLive, type LiveHandle, type LiveStatus, type LiveSubscription } from './live';
import { seedKey, seeded } from './live/seed';
import { SCHEMA, seedStore, takeHandle, userKey } from './session';

export { STATE_HINT, STATE_LABEL, STATES, type State } from './stages';
import type { State } from './stages';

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
	/** I-12: delegated to an agent kind ('claude'), dispatched by the master session. */
	delegate_to?: string | null;
	/** I-49: the question it waits on a person for, shown on its card. */
	needs_decision?: string | null;
	/** I-59: since when GitHub's merge queue is testing its PR. */
	queued_at?: string | null;
	/** I-78: since when next is checking a merged intent; it moves to Proposal once next is green. */
	next_at?: string | null;
};

/** I-8: who holds an intent's claim, and until when (compared with the client's clock). */
export type ClaimRow = {
	intent_id: string;
	agent: string | null;
	actor: string;
	claimed_at: string;
	expires_at: string;
};

export type Todo = { id: string; title: string; done: boolean; dropped?: string | null };
export type Resource = {
	id: string;
	kind: string;
	title: string;
	note: string;
	url: string | null;
	locator: string | null;
	blob_hash: string | null;
	target_id: string | null;
	blob_size?: number | null;
	blob_type?: string | null;
	/** I-169: set on links read by resource.ingest. */
	subtype?: string | null;
	description?: string | null;
	summary?: string | null;
	source_hash?: string | null;
	thumbnail_url?: string | null;
	status?: 'ready' | 'partial';
	meta?: Record<string, unknown>;
};

/** I-169: how a resource's source is named in the browser. */
export const SUBTYPE_LABEL: Record<string, string> = { youtube: 'YouTube', web: 'Web' };
export const subtypeLabel = (s: string) => SUBTYPE_LABEL[s] ?? s;

/** The repository commits, PRs, branches and paths point into. */
export const REPO = 'https://github.com/MaiaCityCoop/maia.city';

/** Where a resource opens: its URL, or GitHub for commits, PRs, branches, files and paths. */
export function resourceHref(r: Resource): string | null {
	if (r.url) return r.url;
	const l = r.locator?.trim();
	if (!l) return null;
	if (r.kind === 'commit' && /^[0-9a-f]{7,40}$/i.test(l)) return `${REPO}/commit/${l}`;
	if (r.kind === 'pr' && /^#?\d+$/.test(l)) return `${REPO}/pull/${l.replace('#', '')}`;
	if (r.kind === 'branch' && /^[\w./-]+$/.test(l)) return `${REPO}/tree/${l}`;
	if ((r.kind === 'file' || r.kind === 'path') && /^[\w./-]+$/.test(l))
		return `${REPO}/blob/main/${l}`;
	return null;
}
export type Trace = {
	id: string;
	kind: string;
	title: string;
	description: string;
	summary: string;
	outcome: 'ok' | 'fail' | 'open';
	resources: Resource[];
	/** The agent (OAuth client) that wrote it, if not written in the browser. */
	agent?: string | null;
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
	/** I-69: the one Skill it belongs to; null until set. */
	skill?: string | null;
};
export type IntentDetail = IntentCard & {
	merge_sha?: string | null;
	claim?: {
		session: string;
		agent: string | null;
		actor: string;
		claimed_at: string;
		expires_at: string;
	} | null;
	name: string;
	goal: string;
	research: string;
	todos: Todo[];
	resources: Resource[];
	trace: Trace[];
	gates: Gate[];
	/** I-88: intents that reference this one, directly or in their trace. */
	referenced_by?: { id: string; name: string; title: string }[];
};

export type Write = { id: string; txid: string };

/** Runs one op through the API (the same ops the MCP offers). */
export const op = <T>(name: string, input: object = {}) =>
	apiJson<T>(`/api/op/${name}`, { method: 'POST', body: JSON.stringify(input) });

/**
 * I-198: every row of a paged list op (G-230), in order: asks page after page until a page comes
 * back shorter than the limit. For a view that shows the whole list.
 */
export async function allPages<T>(name: string, input: object = {}, limit = 500): Promise<T[]> {
	const rows: T[] = [];
	for (let offset = 0; ; offset += limit) {
		const page = await op<T[]>(name, { ...input, limit, cursor: String(offset) });
		rows.push(...page);
		if (page.length < limit) return rows;
	}
}

/** The intent board as live queries; transport-agnostic (see src/lib/live). */
export class Board {
	intents = $state<IntentCard[]>([]);
	requires = $state<{ from_id: string; to_id: string }[]>([]);
	claims = $state<ClaimRow[]>([]);
	status = $state<LiveStatus>('connecting');
	error = $state<string | null>(null);

	#subs: LiveSubscription<unknown>[] = [];
	#main?: LiveSubscription<IntentCard>;

	/** Paints from the stored rows at once, then follows the live queries (I-18). */
	start() {
		const user = userKey();
		this.#main = seeded<IntentCard>(
			() => subscribeLive<IntentCard>(firstFromBoot('intent.live')),
			seedStore,
			seedKey(user, 'intent.live', SCHEMA)
		);
		this.#main.onChange(({ rows, status, error }) => {
			this.intents = rows;
			this.status = status;
			this.error = error;
		});
		const gates = seeded<{ from_id: string; to_id: string }>(
			() => subscribeLive(firstFromBoot('intent.live_gates')),
			seedStore,
			seedKey(user, 'intent.live_gates', SCHEMA)
		);
		gates.onChange(({ rows }) => (this.requires = rows));
		const claims = seeded<ClaimRow>(
			() => subscribeLive(firstFromBoot('intent.live_claims')),
			seedStore,
			seedKey(user, 'intent.live_claims', SCHEMA)
		);
		claims.onChange(({ rows }) => (this.claims = rows));
		this.#subs = [this.#main, gates, claims] as LiveSubscription<unknown>[];
	}

	stop() {
		for (const s of this.#subs) s.close();
	}

	/** The claim on an intent while its lease runs (now: the caller's clock tick). */
	claimOf(id: string, now = Date.now()) {
		return this.claims.find((c) => c.intent_id === id && new Date(c.expires_at).getTime() > now);
	}
}

/** The boot call's handle the first time, a freshly sealed one for every renewal. */
function firstFromBoot(name: string) {
	let first = takeHandle(name);
	return () => {
		const h = first;
		first = undefined;
		return h ? Promise.resolve(h) : op<LiveHandle>(name);
	};
}

/** "3h", "2d": how long ago, compact. */
export function since(iso: string, now = Date.now()) {
	const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
	if (s < 60) return `${Math.floor(s)}s`;
	if (s < 3600) return `${Math.floor(s / 60)}m`;
	if (s < 86400) return `${Math.floor(s / 3600)}h`;
	return `${Math.floor(s / 86400)}d`;
}

/** A resource as the library lists it. */
/** I-88: target_name (I-n, G-n) marks a referenced record listed as itself. */
export type LibraryResource = Resource & {
	created_at: string;
	refs: number;
	target_name?: string | null;
};

export { resourceGroup, type ResourceGroup } from './resource-group';

export function formatBytes(n: number | null | undefined) {
	if (n == null) return '';
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
	return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** One line saying where a resource comes from: its site, its hash and size, or its locator. */
export function resourceSource(r: Resource): string {
	if (r.blob_hash)
		return [`b3:${r.blob_hash.slice(0, 10)}`, formatBytes(r.blob_size), r.blob_type]
			.filter(Boolean)
			.join(' · ');
	if (r.url) {
		try {
			const u = new URL(r.url);
			return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
		} catch {
			return r.url;
		}
	}
	if (r.locator) return r.locator;
	return 'intent';
}
