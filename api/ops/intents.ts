// Intents and the universal entities they reference. Nothing here is owned by an
// intent: todos, resources, trace records and gates stand alone and are connected
// through `ref` (from) -[rel]-> (to).
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import * as z from 'zod';
import { defineOp, OpError, type OpContext } from './registry';

/** Every write returns the id of its transaction, so clients can wait until it has synced. */
const TXID = 'pg_current_xact_id()::text AS txid';
export type Write = { id: string; txid: string };

export const STATES = [
	'idea',
	'defined',
	'working',
	'merged',
	'testing',
	'proposal',
	'live',
	'archived'
] as const;
export type IntentState = (typeof STATES)[number];

export interface Intent {
	id: string;
	seq: number;
	title: string;
	description: string;
	goal: string;
	research: string;
	state: IntentState;
	position: number;
	branch: string | null;
	pr_number: number | null;
	created_at: Date;
	updated_at: Date;
	state_since: Date;
}

const BOARD_SQL = `SELECT id, seq, title, description, state, position, branch, pr_number, updated_at, state_since
	FROM intent WHERE state <> 'archived' ORDER BY position, seq`;
const REQUIRES_SQL = `SELECT from_id, to_id FROM ref WHERE rel = 'requires' ORDER BY from_id, to_id`;
const MAX_BLOB = 5 * 1024 * 1024;

const state = z.enum(STATES);
const title = (max: number) => z.string().trim().min(1).max(max);
const markdown = z.string().max(200_000);
/** An intent by its id, or by its short name ("I-12", "12"). */
const intentKey = z.union([z.uuid(), z.string().regex(/^(I-)?\d+$/i), z.number().int()]);
const uuid = z.uuid();

const one = (rows: Write[]) => {
	if (!rows[0]) throw new OpError(404, 'not_found');
	return rows[0];
};

async function intentId(ctx: OpContext, key: z.infer<typeof intentKey>): Promise<string> {
	const s = String(key);
	if (z.uuid().safeParse(s).success) return s;
	const [row] = await ctx.db.query<{ id: string }>('SELECT id FROM intent WHERE seq = $1', [
		Number(s.replace(/^I-/i, ''))
	]);
	if (!row) throw new OpError(404, 'not_found');
	return row.id;
}

/** Links two entities; harmless if the link exists. Returns the txid. */
async function link(ctx: OpContext, from: string, rel: string, to: string) {
	const [row] = await ctx.db.query<{ txid: string }>(
		`INSERT INTO ref (from_id, rel, to_id, position)
		 VALUES ($1, $2, $3, (SELECT coalesce(max(position), 0) + 1 FROM ref WHERE from_id = $1 AND rel = $2))
		 ON CONFLICT DO NOTHING RETURNING ${TXID}`,
		[from, rel, to]
	);
	if (row) return row.txid;
	const [now] = await ctx.db.query<{ txid: string }>(`SELECT ${TXID}`);
	return now.txid;
}

/** A resource to create: exactly one target (url, locator, blob_hash or target_id). */
type ResourceIn = {
	kind: string;
	title: string;
	note?: string;
	url?: string;
	locator?: string;
	blob_hash?: string;
	target_id?: string;
};

async function createResource(ctx: OpContext, r: ResourceIn): Promise<Write> {
	const targets = [r.url, r.locator, r.blob_hash, r.target_id].filter((v) => v !== undefined);
	if (targets.length !== 1)
		throw new OpError(400, 'bad_input: give exactly one of url, locator, blob_hash, target_id');
	const [w] = await ctx.db.query<Write>(
		`INSERT INTO resource (id, kind, title, note, url, locator, blob_hash, target_id, created_by)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, ${TXID}`,
		[
			crypto.randomUUID(),
			r.kind,
			r.title,
			r.note ?? '',
			r.url ?? null,
			r.locator ?? null,
			r.blob_hash ?? null,
			r.target_id ?? null,
			ctx.user.id
		]
	);
	return w;
}

/** Appends one trace record about the given entities, with its resources. */
async function appendTrace(
	ctx: OpContext,
	t: {
		about: string[];
		kind: string;
		title: string;
		description?: string;
		summary?: string;
		outcome?: string;
		session?: string;
		resources?: ResourceIn[];
	}
): Promise<Write> {
	const id = crypto.randomUUID();
	const [row] = await ctx.db.query<Write>(
		`WITH t AS (
		   INSERT INTO trace (id, kind, title, description, summary, outcome, session, actor)
		   VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id
		 ), r AS (
		   INSERT INTO ref (from_id, rel, to_id) SELECT $1, 'about', unnest($9::uuid[]) RETURNING 1
		 ) SELECT (SELECT id FROM t) AS id, ${TXID}`,
		[
			id,
			t.kind,
			t.title,
			t.description ?? '',
			t.summary ?? '',
			t.outcome ?? 'ok',
			t.session ?? null,
			ctx.user.name,
			t.about
		]
	);
	let txid = row.txid;
	for (const r of t.resources ?? []) {
		const res = await createResource(ctx, r);
		txid = await link(ctx, id, 'resource', res.id);
	}
	return { id, txid };
}

export function blobHash(bytes: Uint8Array) {
	return bytesToHex(blake3(bytes));
}

const traceKind = z.enum([
	'note',
	'tried',
	'rejected',
	'tested',
	'decided',
	'learned',
	'blocked',
	'measured',
	'state'
]);
export const resourceKind = z.enum([
	'paper',
	'article',
	'doc',
	'issue',
	'pr',
	'commit',
	'branch',
	'path',
	'design',
	'file',
	'code',
	'video',
	'intent',
	'other'
]);
/** What a resource points at: one of url, locator (commit sha, PR number, branch, repo path), blob_hash, target_id. */
const resourceIn = z.object({
	kind: resourceKind,
	title: title(200),
	note: z.string().max(1000).optional(),
	url: z
		.url()
		.regex(/^https?:\/\//)
		.optional(),
	locator: z.string().trim().min(1).max(500).optional(),
	blob_hash: z
		.string()
		.regex(/^[0-9a-f]{64}$/)
		.optional(),
	target_id: uuid.optional()
});

const gateFields = {
	title: title(120),
	description: z.string().max(4000).optional(),
	runner: z.enum(['test', 'proof', 'metric', 'review', 'manual']),
	spec: z.record(z.string(), z.unknown()).optional(),
	rule: z
		.string()
		.regex(/^(>=|<=|==|>|<) -?[0-9.]+$/)
		.optional(),
	strength: z.enum(['proved', 'tested', 'measured', 'reviewed', 'guideline']),
	scope: z.enum(['global', 'referenced']).optional(),
	baseline: z.number().nullable().optional()
};

export const intentOps = [
	// --- Reading -------------------------------------------------------------
	defineOp({
		name: 'intent.list',
		kind: 'query',
		role: 'traveler',
		description:
			'All intents that are not archived, ordered by position, with how many gates each references. Pass archived: true for the archived ones instead.',
		input: z.object({ archived: z.boolean().optional() }),
		run: (ctx, { archived }) =>
			ctx.db.query(
				`SELECT i.id, 'I-' || i.seq AS name, i.title, i.description, i.state, i.position, i.branch,
				        i.pr_number, i.state_since,
				        (SELECT count(*)::int FROM ref r WHERE r.from_id = i.id AND r.rel = 'requires') AS gates
				 FROM intent i WHERE (i.state = 'archived') = $1 ORDER BY i.position, i.seq`,
				[archived ?? false]
			)
	}),
	defineOp({
		name: 'intent.live',
		kind: 'query',
		role: 'traveler',
		mcp: false,
		description: 'A live subscription to the intent board for the browser.',
		input: z.object({}),
		run: (ctx) => ctx.live.expose({ sql: BOARD_SQL, params: [] })
	}),
	defineOp({
		name: 'intent.live_gates',
		kind: 'query',
		role: 'traveler',
		mcp: false,
		description: 'A live subscription to which gates each intent requires, for the board.',
		input: z.object({}),
		run: (ctx) => ctx.live.expose({ sql: REQUIRES_SQL, params: [] })
	}),
	defineOp({
		name: 'intent.get',
		kind: 'query',
		role: 'traveler',
		description:
			'One intent with everything it references: todos, resources, trace (newest first), its own gates and the global gates. Read this before working on an intent.',
		input: z.object({ intent: intentKey }),
		run: async (ctx, input) => {
			const id = await intentId(ctx, input.intent);
			const [intent] = await ctx.db.query<Intent>('SELECT * FROM intent WHERE id = $1', [id]);
			if (!intent) throw new OpError(404, 'not_found');
			const [todos, resources, trace, gates] = await Promise.all([
				ctx.db.query(
					`SELECT t.id, t.title, t.done FROM ref r JOIN todo t ON t.id = r.to_id
					 WHERE r.from_id = $1 AND r.rel = 'todo' ORDER BY r.position`,
					[id]
				),
				ctx.db.query(
					`SELECT s.id, s.kind, s.title, s.note, s.url, s.locator, s.blob_hash, s.target_id,
					        b.size::int AS blob_size, b.content_type AS blob_type
					 FROM ref r JOIN resource s ON s.id = r.to_id LEFT JOIN blob b ON b.hash = s.blob_hash
					 WHERE r.from_id = $1 AND r.rel = 'resource' ORDER BY r.position`,
					[id]
				),
				ctx.db.query(
					`SELECT t.id, t.kind, t.title, t.description, t.summary, t.outcome, t.session, t.actor, t.at,
					        coalesce((SELECT json_agg(json_build_object('id', s.id, 'kind', s.kind, 'title', s.title,
					                    'note', s.note, 'url', s.url, 'locator', s.locator, 'blob_hash', s.blob_hash,
					                    'target_id', s.target_id) ORDER BY x.position)
					                  FROM ref x JOIN resource s ON s.id = x.to_id
					                  WHERE x.from_id = t.id AND x.rel = 'resource'), '[]') AS resources
					 FROM ref r JOIN trace t ON t.id = r.from_id
					 WHERE r.to_id = $1 AND r.rel = 'about' ORDER BY t.at DESC LIMIT 500`,
					[id]
				),
				ctx.db.query(
					`SELECT g.id, 'G-' || g.seq AS name, g.title, g.description, g.runner, g.spec, g.rule,
					        g.strength, g.scope, g.baseline,
					        EXISTS (SELECT 1 FROM ref r WHERE r.from_id = $1 AND r.rel = 'requires' AND r.to_id = g.id) AS required,
					        (SELECT v.pass FROM verdict v WHERE v.gate_id = g.id ORDER BY v.at DESC LIMIT 1) AS pass
					 FROM gate g
					 WHERE g.scope = 'global'
					    OR g.id IN (SELECT to_id FROM ref WHERE from_id = $1 AND rel = 'requires')
					 ORDER BY g.scope DESC, g.seq`,
					[id]
				)
			]);
			return { ...intent, name: `I-${intent.seq}`, todos, resources, trace, gates };
		}
	}),

	// --- Intents -------------------------------------------------------------
	defineOp({
		name: 'intent.create',
		kind: 'mutation',
		role: 'admin',
		description:
			'Add an intent at the end of its column (state "idea" unless given). goal and research are Markdown.',
		input: z.object({
			id: uuid.optional(),
			title: title(120),
			description: z.string().trim().max(280).optional(),
			goal: markdown.optional(),
			research: markdown.optional(),
			state: state.optional()
		}),
		run: async (ctx, i) =>
			one(
				await ctx.db.query<Write>(
					`INSERT INTO intent (id, title, description, goal, research, state, position, created_by)
					 VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(position), 0) + 1 FROM intent), $7)
					 RETURNING id, ${TXID}`,
					[
						i.id ?? crypto.randomUUID(),
						i.title,
						i.description ?? '',
						i.goal ?? '',
						i.research ?? '',
						i.state ?? 'idea',
						ctx.user.id
					]
				)
			)
	}),
	defineOp({
		name: 'intent.update',
		kind: 'mutation',
		role: 'admin',
		description:
			"Change an intent's fields (not its state: use intent.move). Pass null for branch or pr_number to clear them.",
		input: z.object({
			intent: intentKey,
			title: title(120).optional(),
			description: z.string().trim().max(280).optional(),
			goal: markdown.optional(),
			research: markdown.optional(),
			position: z.number().optional(),
			branch: z.string().max(200).nullable().optional(),
			pr_number: z.number().int().positive().nullable().optional()
		}),
		run: async (ctx, i) => {
			const id = await intentId(ctx, i.intent);
			return one(
				await ctx.db.query<Write>(
					`UPDATE intent SET title = coalesce($2, title), description = coalesce($3, description),
					   goal = coalesce($4, goal), research = coalesce($5, research),
					   position = coalesce($6, position),
					   branch = CASE WHEN $7::boolean THEN $8::text ELSE branch END,
					   pr_number = CASE WHEN $9::boolean THEN $10::int ELSE pr_number END,
					   updated_at = now()
					 WHERE id = $1 RETURNING id, ${TXID}`,
					[
						id,
						i.title ?? null,
						i.description ?? null,
						i.goal ?? null,
						i.research ?? null,
						i.position ?? null,
						i.branch !== undefined,
						i.branch ?? null,
						i.pr_number !== undefined,
						i.pr_number ?? null
					]
				)
			);
		}
	}),
	defineOp({
		name: 'intent.move',
		kind: 'mutation',
		role: 'admin',
		description:
			'Move an intent to another state (idea, defined, working, merged, testing, proposal, live, archived). Writes a "state" record to its trace; give why to say the reason.',
		input: z.object({
			intent: intentKey,
			state,
			why: z.string().trim().max(200).optional(),
			position: z.number().optional()
		}),
		run: async (ctx, i) => {
			const id = await intentId(ctx, i.intent);
			const [before] = await ctx.db.query<{ state: string }>(
				'SELECT state FROM intent WHERE id = $1',
				[id]
			);
			if (!before) throw new OpError(404, 'not_found');
			const w = one(
				await ctx.db.query<Write>(
					`UPDATE intent SET state = $2, position = coalesce($3, position), updated_at = now(),
					   state_since = CASE WHEN state = $2 THEN state_since ELSE now() END
					 WHERE id = $1 RETURNING id, ${TXID}`,
					[id, i.state, i.position ?? null]
				)
			);
			if (before.state === i.state) return w;
			const t = await appendTrace(ctx, {
				about: [id],
				kind: 'state',
				title: `${before.state} -> ${i.state}`,
				description: i.why
			});
			return { id, txid: t.txid };
		}
	}),

	// --- Todos (universal) ---------------------------------------------------
	defineOp({
		name: 'todo.add',
		kind: 'mutation',
		role: 'admin',
		description: 'Add a todo to an intent (or to any entity by its id, given as about).',
		input: z.object({
			intent: intentKey.optional(),
			about: uuid.optional(),
			title: title(200)
		}),
		run: async (ctx, i) => {
			const owner = i.about ?? (i.intent !== undefined ? await intentId(ctx, i.intent) : null);
			if (!owner) throw new OpError(400, 'bad_input: intent or about is required');
			const id = crypto.randomUUID();
			await ctx.db.query('INSERT INTO todo (id, title, created_by) VALUES ($1, $2, $3)', [
				id,
				i.title,
				ctx.user.id
			]);
			return { id, txid: await link(ctx, owner, 'todo', id) };
		}
	}),
	defineOp({
		name: 'todo.update',
		kind: 'mutation',
		role: 'admin',
		description: 'Rename a todo or mark it done / not done.',
		input: z.object({ id: uuid, title: title(200).optional(), done: z.boolean().optional() }),
		run: async (ctx, i) =>
			one(
				await ctx.db.query<Write>(
					`UPDATE todo SET title = coalesce($2, title), done = coalesce($3, done), updated_at = now()
					 WHERE id = $1 RETURNING id, ${TXID}`,
					[i.id, i.title ?? null, i.done ?? null]
				)
			)
	}),
	defineOp({
		name: 'todo.remove',
		kind: 'mutation',
		role: 'admin',
		description: 'Delete a todo and every link to it.',
		input: z.object({ id: uuid }),
		run: async (ctx, { id }) => {
			await ctx.db.query('DELETE FROM ref WHERE to_id = $1 OR from_id = $1', [id]);
			return one(
				await ctx.db.query<Write>(`DELETE FROM todo WHERE id = $1 RETURNING id, ${TXID}`, [id])
			);
		}
	}),

	// --- Blobs and resources (universal) -------------------------------------
	defineOp({
		name: 'blob.put',
		kind: 'mutation',
		role: 'admin',
		description:
			'Store bytes (base64, max 5 MB) by their BLAKE3 hash, computed here. Storing the same bytes again returns the same hash. Link it with resource.add.',
		input: z.object({
			base64: z.string(),
			contentType: z.string().max(100).default('application/octet-stream')
		}),
		run: async (ctx, { base64, contentType }) => {
			const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
			if (bytes.length > MAX_BLOB) throw new OpError(400, 'too_large');
			const hash = blobHash(bytes);
			const [known] = await ctx.db.query('SELECT 1 FROM blob WHERE hash = $1', [hash]);
			if (!known) await ctx.files.put(`blobs/${hash}`, bytes, contentType);
			await ctx.db.query(
				`INSERT INTO blob (hash, size, content_type, created_by) VALUES ($1, $2, $3, $4)
				 ON CONFLICT (hash) DO NOTHING`,
				[hash, bytes.length, contentType, ctx.user.id]
			);
			return { hash, size: bytes.length };
		}
	}),
	defineOp({
		name: 'blob.url',
		kind: 'query',
		role: 'traveler',
		description: 'A 60-second download link for a blob, by its BLAKE3 hash.',
		input: z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) }),
		run: async (ctx, { hash }) => {
			const [row] = await ctx.db.query('SELECT 1 FROM blob WHERE hash = $1', [hash]);
			if (!row) throw new OpError(404, 'not_found');
			return { url: await ctx.files.downloadUrl(`blobs/${hash}`, 60) };
		}
	}),
	defineOp({
		name: 'resource.add',
		kind: 'mutation',
		role: 'admin',
		description:
			'Add a resource and link it to an intent (or to any entity, as about). kind: paper, article, doc, issue, pr, commit, branch, file, path, design, code, video, intent, other. Exactly one target: url, locator (a commit sha, PR number, branch name or repo path, for kinds commit, pr, branch, file, path), blob_hash (from blob.put) or target_id (e.g. another intent).',
		input: resourceIn.extend({ intent: intentKey.optional(), about: uuid.optional() }),
		run: async (ctx, { intent, about, ...r }) => {
			const owner = about ?? (intent !== undefined ? await intentId(ctx, intent) : null);
			const w = await createResource(ctx, r);
			if (!owner) return w;
			return { id: w.id, txid: await link(ctx, owner, 'resource', w.id) };
		}
	}),
	defineOp({
		name: 'resource.list',
		kind: 'query',
		role: 'traveler',
		description: 'All resources, newest first. q finds words in the title, note, URL or locator.',
		input: z.object({ q: z.string().max(200).optional() }),
		run: (ctx, { q }) =>
			ctx.db.query(
				`SELECT id, kind, title, note, url, locator, blob_hash, target_id, created_at FROM resource
				 WHERE $1::text IS NULL
				    OR title || ' ' || note || ' ' || coalesce(url, '') || ' ' || coalesce(locator, '') ILIKE '%' || $1 || '%'
				 ORDER BY created_at DESC LIMIT 500`,
				[q ?? null]
			)
	}),

	// --- Links (universal) ---------------------------------------------------
	defineOp({
		name: 'ref.add',
		kind: 'mutation',
		role: 'admin',
		description:
			'Link two existing entities: rel is todo, resource, requires (intent -> gate) or about (trace -> anything).',
		input: z.object({
			from: uuid,
			rel: z.enum(['todo', 'resource', 'requires', 'about']),
			to: uuid
		}),
		run: async (ctx, i) => ({ id: i.to, txid: await link(ctx, i.from, i.rel, i.to) })
	}),
	defineOp({
		name: 'ref.remove',
		kind: 'mutation',
		role: 'admin',
		description: 'Remove a link between two entities. The entities themselves stay.',
		input: z.object({
			from: uuid,
			rel: z.enum(['todo', 'resource', 'requires', 'about']),
			to: uuid
		}),
		run: async (ctx, i) => {
			const [row] = await ctx.db.query<{ txid: string }>(
				`DELETE FROM ref WHERE from_id = $1 AND rel = $2 AND to_id = $3 RETURNING ${TXID}`,
				[i.from, i.rel, i.to]
			);
			if (!row) throw new OpError(404, 'not_found');
			return { id: i.to, txid: row.txid };
		}
	}),

	// --- Trace (universal, append-only) --------------------------------------
	defineOp({
		name: 'trace.append',
		kind: 'mutation',
		role: 'admin',
		description:
			'Write one memory record at every checkpoint while working. Shape: kind (note, tried, rejected, tested, decided, learned, blocked, measured); title (one line, max 200: what happened or was decided); description (one line, max 280: why it matters); summary (Markdown, max 8000: context, what exactly happened or was measured, what it means next); outcome (ok, fail, open); resources (what it rests on: commits, PRs, branches, files and paths by locator, links by url, blobs by hash); about (the intent, plus any other entity ids). Records are never edited.',
		input: z.object({
			intent: intentKey.optional(),
			about: z.array(uuid).max(20).optional(),
			kind: traceKind.exclude(['state']),
			title: title(200),
			description: z.string().trim().max(280).optional(),
			summary: z.string().max(8000).optional(),
			outcome: z.enum(['ok', 'fail', 'open']).optional(),
			resources: z.array(resourceIn).max(20).optional(),
			session: z.string().max(200).optional()
		}),
		run: async (ctx, i) => {
			const about = [...(i.about ?? [])];
			if (i.intent !== undefined) about.unshift(await intentId(ctx, i.intent));
			if (!about.length) throw new OpError(400, 'bad_input: intent or about is required');
			return appendTrace(ctx, { ...i, about });
		}
	}),

	// --- Gates (universal) ---------------------------------------------------
	defineOp({
		name: 'gate.list',
		kind: 'query',
		role: 'traveler',
		description:
			'All gates: global ones apply to every intent; referenced ones only to the intents that require them. Read the global gates as working instructions.',
		input: z.object({ scope: z.enum(['global', 'referenced']).optional() }),
		run: (ctx, { scope }) =>
			ctx.db.query(
				`SELECT g.id, 'G-' || g.seq AS name, g.title, g.description, g.runner, g.spec, g.rule,
				        g.strength, g.scope, g.baseline,
				        (SELECT count(*)::int FROM ref r WHERE r.to_id = g.id AND r.rel = 'requires') AS required_by
				 FROM gate g WHERE $1::text IS NULL OR g.scope = $1 ORDER BY g.scope DESC, g.seq`,
				[scope ?? null]
			)
	}),
	defineOp({
		name: 'gate.create',
		kind: 'mutation',
		role: 'admin',
		description:
			'Define a gate. runner: test, proof, metric, review or manual; strength: proved, tested, measured, reviewed or guideline; scope global (every intent) or referenced (link it with intent.require). rule like ">= 1".',
		input: z.object(gateFields),
		run: async (ctx, g) =>
			one(
				await ctx.db.query<Write>(
					`INSERT INTO gate (id, title, description, runner, spec, rule, strength, scope, baseline, owner)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, ${TXID}`,
					[
						crypto.randomUUID(),
						g.title,
						g.description ?? '',
						g.runner,
						JSON.stringify(g.spec ?? {}),
						g.rule ?? '== 1',
						g.strength,
						g.scope ?? 'referenced',
						g.baseline ?? null,
						ctx.user.name
					]
				)
			)
	}),
	defineOp({
		name: 'gate.update',
		kind: 'mutation',
		role: 'admin',
		description:
			"Change a gate's text, spec or scope. Rule and baseline changes come with the judge.",
		input: z.object({
			id: uuid,
			title: title(120).optional(),
			description: z.string().max(4000).optional(),
			spec: z.record(z.string(), z.unknown()).optional(),
			scope: z.enum(['global', 'referenced']).optional()
		}),
		run: async (ctx, g) =>
			one(
				await ctx.db.query<Write>(
					`UPDATE gate SET title = coalesce($2, title), description = coalesce($3, description),
					   spec = coalesce($4::jsonb, spec), scope = coalesce($5, scope), updated_at = now()
					 WHERE id = $1 RETURNING id, ${TXID}`,
					[
						g.id,
						g.title ?? null,
						g.description ?? null,
						g.spec ? JSON.stringify(g.spec) : null,
						g.scope ?? null
					]
				)
			)
	}),
	defineOp({
		name: 'intent.require',
		kind: 'mutation',
		role: 'admin',
		description: 'Make an intent require a gate (by gate id). Undo with ref.remove (rel requires).',
		input: z.object({ intent: intentKey, gate: uuid }),
		run: async (ctx, i) => {
			const id = await intentId(ctx, i.intent);
			const [g] = await ctx.db.query('SELECT 1 FROM gate WHERE id = $1', [i.gate]);
			if (!g) throw new OpError(404, 'not_found');
			return { id, txid: await link(ctx, id, 'requires', i.gate) };
		}
	})
];
