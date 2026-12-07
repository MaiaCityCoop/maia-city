// The gate library (I-6): gates are standalone and versioned. Every version is immutable
// and named by its def_hash; activating a version may never loosen the gate's rule.
import * as z from 'zod';
import { SKILLS } from '../../src/lib/skills';
import { gateTwins } from './duplicates';
import { defHash } from '../gates/def-hash';
import { isLooser, parseRule } from '../gates/rule';
import { propose } from './gate-changes';
import { intentId, intentKey, storeBlob, type Write } from './intents';
import { defineOp, OpError, type OpContext } from './registry';

const TXID = 'pg_current_xact_id()::text AS txid';
const uuid = z.uuid();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
/** A gate by id or by its short name ("G-3", "3"). */
const gateKey = z.union([uuid, z.string().regex(/^(G-)?\d+$/i)]);

const rule = z
	.string()
	.trim()
	.regex(/^(>=|<=|==|>|<) -?[0-9.]+$/)
	.refine((r) => {
		try {
			parseRule(r);
			return true;
		} catch {
			return false;
		}
	}, 'bad rule');

async function gateId(ctx: OpContext, key: string): Promise<string> {
	if (uuid.safeParse(key).success) return key;
	const [row] = await ctx.db.query<{ id: string }>('SELECT id FROM gate WHERE seq = $1', [
		Number(key.replace(/^G-/i, ''))
	]);
	if (!row) throw new OpError(404, 'not_found');
	return row.id;
}

/** v0 runs these runners in CI; review, proof and manual gates are judged elsewhere. */
export const RUNNABLE = ['test', 'metric'];

/**
 * The gates a CI run measures: active global gates, gates of delivered intents, and those of
 * the PR's own intent. The one copy of that rule: gate.plan runs it, gate.audit reports it.
 */
export function plannedGates(ctx: OpContext, intent: string | null) {
	return ctx.db.query<{ gate_id: string }>(
		`SELECT g.id AS gate_id, 'G-' || g.seq AS name, g.title, g.def_hash, d.runner, d.spec, d.rule, d.source_hash
		 FROM gate g JOIN gate_def d ON d.gate_id = g.id AND d.def_hash = g.def_hash
		 WHERE g.state = 'active' AND d.runner = ANY($2::text[])
		   AND (g.scope = 'global'
		        OR g.id IN (SELECT to_id FROM ref WHERE from_id = $1 AND rel = 'requires')
		        OR g.id IN (
		              SELECT r.to_id FROM ref r JOIN intent i ON i.id = r.from_id
		              WHERE r.rel = 'requires' AND i.state IN ('merged', 'proposal', 'shipping', 'live')))
		 ORDER BY g.seq`,
		[intent, RUNNABLE]
	);
}

type AuditRow = {
	id: string;
	skill: string | null;
	name: string;
	title: string;
	scope: string;
	state: string;
	runner: string;
	intents: { name: string; state: string }[];
	last_main: { pass: boolean; value: number; ms: number | null; commit_sha: string } | null;
};
const STATUSES = ['measured', 'building', 'text', 'idle', 'draft', 'retired'] as const;

function auditStatus(g: AuditRow, onMain: Set<string>): (typeof STATUSES)[number] {
	if (g.state !== 'active') return g.state === 'draft' ? 'draft' : 'retired';
	if (!RUNNABLE.includes(g.runner)) return 'text';
	if (onMain.has(g.id)) return 'measured';
	return g.intents.some((i) => i.state !== 'archived') ? 'building' : 'idle';
}

type Def = {
	def_hash: string;
	runner: string;
	spec: Record<string, unknown>;
	rule: string;
	tolerance: number;
	source_hash: string;
};

const specKey = (s: Record<string, unknown>) => `${s.path ?? ''}\u0000${s.name ?? ''}`;

/**
 * I-53: what a gate tests is a person's decision once it has been active. Agents act as admin, so
 * otherwise an agent could swap a gate's test for one that always passes. First versions, and new
 * rules over the same test, stay with the agents.
 */
async function personForNewTest(ctx: OpContext, id: string, next: Def) {
	if (!ctx.user.agent) return;
	const [last] = await ctx.db.query<Def>(
		`SELECT d.* FROM gate g JOIN gate_def d ON d.gate_id = g.id AND d.def_hash = g.def_hash
		 WHERE g.id = $1 AND g.activated_at IS NOT NULL`,
		[id]
	);
	if (!last) return;
	if (last.source_hash !== next.source_hash || specKey(last.spec) !== specKey(next.spec))
		throw new OpError(
			403,
			'needs_person: a new test for an active gate needs a person to activate it'
		);
}

/** A new version may never loosen the active rule, however it is activated (I-6). */
async function refuseLooser(ctx: OpContext, id: string, next: Def) {
	const [cur] = await ctx.db.query<Def>(
		`SELECT d.* FROM gate g JOIN gate_def d ON d.gate_id = g.id AND d.def_hash = g.def_hash
		 WHERE g.id = $1 AND g.state = 'active'`,
		[id]
	);
	if (
		cur &&
		cur.def_hash !== next.def_hash &&
		(cur.runner !== next.runner ||
			isLooser(next.rule, cur.rule) ||
			Number(next.tolerance) > Number(cur.tolerance))
	)
		throw new OpError(400, 'looser_rule');
}

/** New tests or specs for gates that are active: each waits for a person (I-53, I-56). */
export const PENDING_GATES = `SELECT g.id AS gate_id, 'G-' || g.seq AS name, g.title, d.def_hash, d.created_by, d.created_at
	FROM gate g
	JOIN gate_def a ON a.def_hash = g.def_hash AND a.gate_id = g.id
	JOIN gate_def d ON d.gate_id = g.id AND d.created_at > a.created_at
	WHERE g.activated_at IS NOT NULL AND g.state = 'active'
	  AND (d.source_hash <> a.source_hash OR d.spec::text <> a.spec::text)
	  AND NOT EXISTS (SELECT 1 FROM gate_change c WHERE c.gate_id = g.id AND c.def_hash = d.def_hash)`;

export const gateOps = [
	defineOp({
		name: 'gate.define',
		kind: 'mutation',
		role: 'admin',
		description:
			'Define a gate, or a new version of one (give id). runner: test or metric (CI runs these), or duration (I-67: the wall time of a stage in seconds, reported by the push job; spec.path stage/main, stage/next or stage/live; judged by the median of the last five); spec: { path, name? } where path is where the source is written in the workspace and name filters a test; rule like "== 1" or "<= 180000"; tolerance is the ratchet slack (0.05 = 5%); source is the test or measure script as base64 (or the hash of a stored blob). skill puts it in one of the six Skills (I-84). The version is a draft until gate.activate. With intent, it is proposed on that intent instead (also how an active or global gate changes): measured on its PR only and activated by the judge when the PR merges. Measures must be deterministic: no network, clock or unseeded randomness.',
		input: z.object({
			id: gateKey.optional(),
			intent: intentKey.optional(),
			title: z.string().trim().min(1).max(120),
			description: z.string().max(4000).optional(),
			runner: z.enum(['test', 'proof', 'metric', 'review', 'manual', 'duration']),
			spec: z.object({
				path: z.string().regex(/^[\w./-]+$/),
				name: z.string().max(200).optional()
			}),
			rule,
			tolerance: z.number().min(0).lt(1).optional(),
			strength: z.enum(['proved', 'tested', 'measured', 'reviewed', 'guideline']),
			scope: z.enum(['global', 'referenced']).optional(),
			/** I-84: the one Skill it belongs to (I-69), so a new gate never lands in 'No skill yet'. */
			skill: z.enum(SKILLS).optional(),
			source: z.union([
				z.object({ base64: z.string().min(1), contentType: z.string().max(100).optional() }),
				z.object({ hash })
			])
		}),
		run: async (ctx, g) => {
			// I-67: a duration gate names its stage and only bounds time from above.
			if (g.runner === 'duration' && !/^stage\/(main|next|live)$/.test(g.spec.path))
				throw new OpError(
					400,
					'bad_input: a duration gate is spec.path stage/main, stage/next or stage/live'
				);
			if (g.runner === 'duration' && !/^<=? /.test(g.rule))
				throw new OpError(400, 'bad_input: a duration gate bounds seconds from above (<= or <)');
			let source_hash: string;
			if ('hash' in g.source) {
				const [b] = await ctx.db.query('SELECT 1 FROM blob WHERE hash = $1', [g.source.hash]);
				if (!b) throw new OpError(404, 'not_found');
				source_hash = g.source.hash;
			} else {
				const bytes = new Uint8Array(Buffer.from(g.source.base64, 'base64'));
				source_hash = await storeBlob(ctx, bytes, g.source.contentType ?? 'text/typescript');
			}
			const def = {
				runner: g.runner,
				spec: g.spec,
				rule: g.rule,
				tolerance: g.tolerance ?? 0,
				source_hash
			};
			const def_hash = defHash(def);
			const intent = g.intent === undefined ? null : await intentId(ctx, g.intent);
			const id = g.id ? await gateId(ctx, g.id) : crypto.randomUUID();
			// A proposal leaves an existing gate as it is until its PR merges.
			if (g.id && intent) await refuseLooser(ctx, id, { ...def, def_hash });
			else if (g.id) {
				await ctx.db.query(
					`UPDATE gate SET title = $2, description = coalesce($3, description), strength = $4,
					   scope = coalesce($5, scope),
					   skill_id = coalesce((SELECT id FROM skill WHERE name = $6), skill_id), updated_at = now() WHERE id = $1`,
					[id, g.title, g.description ?? null, g.strength, g.scope ?? null, g.skill ?? null]
				);
			} else {
				await ctx.db.query(
					`INSERT INTO gate (id, title, description, runner, spec, rule, strength, scope, owner, skill_id, state)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, (SELECT id FROM skill WHERE name = $10), 'draft')`,
					[
						id,
						g.title,
						g.description ?? '',
						g.runner,
						JSON.stringify(g.spec),
						g.rule,
						g.strength,
						g.scope ?? 'referenced',
						ctx.user.name,
						g.skill ?? null
					]
				);
			}
			const [w] = await ctx.db.query<{ txid: string }>(
				`INSERT INTO gate_def (def_hash, gate_id, runner, spec, rule, tolerance, source_hash, created_by)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
				 ON CONFLICT (gate_id, def_hash) DO UPDATE SET def_hash = excluded.def_hash
				 RETURNING ${TXID}`,
				[
					def_hash,
					id,
					def.runner,
					JSON.stringify(def.spec),
					def.rule,
					def.tolerance,
					source_hash,
					ctx.user.name
				]
			);
			if (intent) {
				await ctx.db.query(
					`INSERT INTO ref (from_id, rel, to_id) VALUES ($1, 'requires', $2) ON CONFLICT DO NOTHING`,
					[intent, id]
				);
				const txid = await propose(ctx, intent, id, def_hash);
				return { id: id, def_hash, txid, duplicates: await gateTwins(ctx, id, def_hash) };
			}
			// I-86: a twin is reported for reuse, never merged: this gate keeps its own UUID.
			return { id: id, def_hash, txid: w.txid, duplicates: await gateTwins(ctx, id, def_hash) };
		}
	}),
	defineOp({
		name: 'gate.activate',
		kind: 'mutation',
		role: 'admin',
		description:
			'Make a defined version of a gate the active one. Refused if it would loosen the active rule (a looser rule, a wider tolerance, another runner or another direction). Activation by an admin. An agent may activate the first version of a gate and tighten its rule; another source or spec for a gate that was ever active needs a person (needs_person, I-53).',
		input: z.object({ id: gateKey, def_hash: hash }),
		run: async (ctx, i) => {
			const id = await gateId(ctx, i.id);
			const [next] = await ctx.db.query<Def>(
				'SELECT * FROM gate_def WHERE def_hash = $1 AND gate_id = $2',
				[i.def_hash, id]
			);
			if (!next) throw new OpError(404, 'not_found');
			await personForNewTest(ctx, id, next);
			await refuseLooser(ctx, id, next);
			const [w] = await ctx.db.query<Write>(
				`UPDATE gate SET def_hash = $2, runner = $3, spec = $4, rule = $5, state = 'active',
				   activated_by = $6, activated_at = now(), updated_at = now()
				 WHERE id = $1 RETURNING id, ${TXID}`,
				[id, next.def_hash, next.runner, JSON.stringify(next.spec), next.rule, ctx.user.name]
			);
			return w;
		}
	}),
	defineOp({
		name: 'gate.retire',
		kind: 'mutation',
		role: 'admin',
		description:
			"Retire a gate: no longer measured; its history stays. With intent, the retirement is proposed on that intent and takes effect when its PR merges. Without, it is a person's decision: agent sessions are refused (needs_person, I-53).",
		input: z.object({ id: gateKey, intent: intentKey.optional() }),
		run: async (ctx, i) => {
			if (i.intent !== undefined) {
				const id = await gateId(ctx, i.id);
				return { id, txid: await propose(ctx, await intentId(ctx, i.intent), id, null) };
			}
			if (ctx.user.agent)
				throw new OpError(403, "needs_person: retiring a gate is a person's decision");
			const id = await gateId(ctx, i.id);
			const [w] = await ctx.db.query<Write>(
				`UPDATE gate SET state = 'retired', updated_at = now() WHERE id = $1 RETURNING id, ${TXID}`,
				[id]
			);
			return w;
		}
	}),
	// I-56: people are asked on the board, not in a chat.
	defineOp({
		name: 'decision.list',
		kind: 'query',
		role: 'admin',
		description:
			'What waits for a person: new tests or specs for gates that were ever active (an agent cannot activate them; a person approves in the gate viewer) and intents that asked a question (intent.ask). Newest first.',
		input: z.object({}),
		run: async (ctx) => ({
			gates: await ctx.db.query(`${PENDING_GATES} ORDER BY d.created_at DESC`),
			intents: await ctx.db.query(
				`SELECT id, 'I-' || seq AS name, title, needs_decision AS question, updated_at
				 FROM intent WHERE needs_decision IS NOT NULL AND state <> 'archived'
				 ORDER BY updated_at DESC`
			)
		})
	}),
	defineOp({
		name: 'gate.library',
		kind: 'query',
		role: 'admin',
		description:
			'Every gate for the Skills view, global ones first: its Skill (I-69), rule, strength, state, baseline, active def_hash, its latest verdict (pass, value, limit, commit), its trend (the values of its last 20 verdicts on main, oldest first) and how many intents require it.',
		input: z.object({}),
		run: (ctx) =>
			ctx.db.query(
				`SELECT g.id, 'G-' || g.seq AS name, g.title, g.description, g.runner, g.rule, g.strength,
				        g.scope, g.state, g.baseline, g.def_hash, g.updated_at, g.skill_id,
				        (SELECT s.name FROM skill s WHERE s.id = g.skill_id) AS skill,
				        (SELECT json_build_object('pass', v.pass, 'value', v.value, 'limit', v.limit_value,
				                  'commit_sha', v.commit_sha, 'pr_number', v.pr_number, 'at', v.at)
				           FROM verdict v WHERE v.gate_id = g.id ORDER BY v.at DESC, v.xmin::text::bigint DESC LIMIT 1) AS latest,
				        (SELECT coalesce(json_agg(t.value ORDER BY t.at, t.tx), '[]'::json) FROM (
				           SELECT v.value, v.at, v.xmin::text::bigint AS tx FROM verdict v
				            WHERE v.gate_id = g.id AND v.pr_number IS NULL
				            ORDER BY v.at DESC, tx DESC LIMIT 20) t) AS trend,
				        (SELECT count(*)::int FROM ref r WHERE r.to_id = g.id AND r.rel = 'requires') AS required_by
				 FROM gate g
				 ORDER BY (g.scope = 'global') DESC, g.seq`
			)
	}),
	defineOp({
		name: 'gate.skill',
		kind: 'mutation',
		role: 'admin',
		description: `Put a gate in its one Skill (I-69): ${SKILLS.join(', ')}. A grouping for the Skills view and for agents, not part of the gate's definition: no new version, no approval.`,
		input: z.object({ gate: gateKey, skill: z.enum(SKILLS) }),
		run: async (ctx, { gate, skill }) => {
			const id = await gateId(ctx, gate);
			const [row] = await ctx.db.query<{ id: string; txid: string }>(
				`UPDATE gate SET skill_id = (SELECT id FROM skill WHERE name = $2), updated_at = now()
				 WHERE id = $1 RETURNING id, ${TXID}`,
				[id, skill]
			);
			return row;
		}
	}),
	defineOp({
		name: 'gate.audit',
		kind: 'query',
		role: 'admin',
		description:
			"What really measures each gate, and which active gates have no Skill yet (no_skill, I-69). status: measured (every PR and every push to main), building (only its own intent's PR), text (instructions only, never scored), idle (active, but nothing measures it), draft, retired. Pushes to next and live measure no gates. last_main is the latest verdict on main (value, ms), never a PR's.",
		input: z.object({}),
		run: async (ctx) => {
			const onMain = new Set((await plannedGates(ctx, null)).map((g) => g.gate_id));
			const rows = await ctx.db.query<AuditRow>(
				`SELECT g.id, 'G-' || g.seq AS name, g.title, g.scope, g.state, g.runner,
				        (SELECT s.name FROM skill s WHERE s.id = g.skill_id) AS skill,
				        (SELECT coalesce(json_agg(json_build_object('name', 'I-' || i.seq, 'state', i.state) ORDER BY i.seq), '[]')
				           FROM ref r JOIN intent i ON i.id = r.from_id
				           WHERE r.to_id = g.id AND r.rel = 'requires') AS intents,
				        (SELECT json_build_object('pass', v.pass, 'value', v.value, 'ms', m.ms, 'commit_sha', v.commit_sha)
				           FROM verdict v LEFT JOIN measurement m ON m.id = v.measurement_id
				           WHERE v.gate_id = g.id AND v.ref = 'refs/heads/main'
				           ORDER BY v.at DESC LIMIT 1) AS last_main
				 FROM gate g ORDER BY g.seq`
			);
			const gates = rows.map((g) => ({ ...g, status: auditStatus(g, onMain) }));
			const counts = Object.fromEntries(
				STATUSES.map((s) => [s, gates.filter((g) => g.status === s).length])
			);
			// I-69: every active gate belongs to exactly one Skill; these have none yet.
			const no_skill = gates.filter((g) => g.state === 'active' && !g.skill).map((g) => g.name);
			return { counts, gates, no_skill };
		}
	}),
	defineOp({
		name: 'gate.get',
		kind: 'query',
		role: 'admin',
		description:
			'One gate with every version, the ratchet history, its last 50 verdicts (a failing one with its run log_hash, for blob.text) and the intents that require it.',
		input: z.object({ id: gateKey }),
		run: async (ctx, i) => {
			const id = await gateId(ctx, i.id);
			const [gate] = await ctx.db.query(
				`SELECT g.*, 'G-' || g.seq AS name FROM gate g WHERE g.id = $1`,
				[id]
			);
			if (!gate) throw new OpError(404, 'not_found');
			const [defs, baselines, verdicts, intents] = await Promise.all([
				ctx.db.query('SELECT * FROM gate_def WHERE gate_id = $1 ORDER BY created_at DESC', [id]),
				ctx.db.query('SELECT value, commit_sha, at FROM baseline WHERE gate_id = $1 ORDER BY at', [
					id
				]),
				ctx.db.query(
					`SELECT v.id, v.def_hash, v.commit_sha, v.ref, v.pr_number, v.value, v.limit_value, v.pass,
					        v.judge, v.at, CASE WHEN v.pass THEN NULL ELSE m.log_hash END AS log_hash
					 FROM verdict v LEFT JOIN measurement m ON m.id = v.measurement_id
					 WHERE v.gate_id = $1 ORDER BY v.at DESC LIMIT 50`,
					[id]
				),
				ctx.db.query(
					`SELECT i.id, 'I-' || i.seq AS name, i.title, i.state FROM ref r JOIN intent i ON i.id = r.from_id
					 WHERE r.to_id = $1 AND r.rel = 'requires' ORDER BY i.seq`,
					[id]
				)
			]);
			return { ...gate, defs, baselines, verdicts, required_by: intents };
		}
	})
];
