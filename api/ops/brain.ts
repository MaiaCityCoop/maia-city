// I-97 Brain 1: one shared brain for every agent, on Postgres. The store and its laws after the
// mnemos-mcp architecture (spec brain-engine.md), as our own code. The server never writes in an
// agent's voice: every word stored here arrived in an op's input. Beliefs move only by a verdict.
// Every row records the agent (OAuth client) and person who wrote it.
import * as z from 'zod';
import {
	classify,
	decayStep,
	importance,
	initialDynamics,
	livedHours,
	reconsolidate,
	searchWords
} from '../brain/laws';
import { defineOp, OpError, type OpContext } from './registry';

type Q = <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>;

/** Runs fn in one transaction: a failed write leaves nothing. */
async function tx<T>(ctx: OpContext, fn: (q: Q) => Promise<T>): Promise<T> {
	const client = await ctx.db.pool.connect();
	const q: Q = async (sql, params) => (await client.query(sql, params)).rows;
	try {
		await client.query('BEGIN');
		const out = await fn(q);
		await client.query('COMMIT');
		return out;
	} catch (e) {
		await client.query('ROLLBACK');
		throw e;
	} finally {
		client.release();
	}
}

/** Who writes: the agent's client and the person it acts for. */
const author = (ctx: OpContext) => ({
	agent: ctx.user.agent ? (ctx.user.client ?? ctx.user.name) : '',
	person: ctx.user.name
});
const sessionOf = (ctx: OpContext, given?: string) =>
	given ?? ctx.user.session ?? `user:${ctx.user.id}`;

/** Every op but maintenance marks today as lived: the brain's clock runs on activity. */
const live = (ctx: OpContext) =>
	ctx.db.query(
		`INSERT INTO brain_lived_day (day) VALUES ((now() AT TIME ZONE 'utc')::date)
		 ON CONFLICT DO NOTHING`
	);

type Memory = {
	id: string;
	content: string;
	context: string;
	impact: string;
	kind: string;
	domain: string;
	tags: string[];
	confidence: number;
	salience: number;
	strength: number;
	stability: number;
	accessibility: number;
	state: string;
	archive_reason: string | null;
	standing: boolean;
	superseded_by: string | null;
	project: string | null;
	agent: string;
	person: string;
	created_at: string;
	reconsolidation_count: number;
};
const SHOWN = `m.id, m.content, m.context, m.impact, m.kind, m.domain, m.tags, m.state, m.standing,
	m.project, m.agent, m.person, m.created_at, m.last_accessed, m.access_count`;

/**
 * The current memory an id names: a memory or note id, followed along corrections to the live
 * version. Forgotten ones are not found; faded ones (decay) are.
 */
async function current(q: Q, id: string): Promise<Memory> {
	const [start] = await q<{ id: string }>(
		`SELECT id FROM brain_memory WHERE id = $1
		 UNION ALL SELECT memory_id FROM brain_note WHERE id = $1`,
		[id]
	);
	if (!start) throw new OpError(404, 'not_found');
	let m: Memory | undefined;
	for (let next: string | null = start.id; next; next = m.superseded_by)
		[m] = await q<Memory>('SELECT * FROM brain_memory WHERE id = $1', [next]);
	if (!m || m.archive_reason === 'forgotten') throw new OpError(404, 'not_found');
	return m;
}

const linkCount = async (q: Q, id: string) =>
	(
		await q<{ n: number }>(
			'SELECT count(*)::int AS n FROM brain_link WHERE source_id = $1 OR target_id = $1',
			[id]
		)
	)[0].n;

/**
 * Reinforces memories shown to a reader, at most once per session each, wakes them, and links
 * the first 15 of them co_activated (never supports). Writes no version.
 */
async function reinforce(q: Q, session: string, ids: string[]) {
	const claimed: string[] = [];
	for (const id of ids) {
		const [c] = await q(
			`INSERT INTO brain_reinforcement (session, memory_id) VALUES ($1, $2)
			 ON CONFLICT DO NOTHING RETURNING memory_id`,
			[session, id]
		);
		if (!c) continue;
		claimed.push(id);
		const [m] = await q<Memory>('SELECT * FROM brain_memory WHERE id = $1', [id]);
		const r = reconsolidate(m, await linkCount(q, id));
		await q(
			`UPDATE brain_memory SET strength = $2, stability = $3, accessibility = $4,
			 reconsolidation_count = $5, access_count = access_count + 1, last_accessed = now(),
			 state = 'active', archive_reason = NULL, archived_at = NULL WHERE id = $1`,
			[id, r.strength, r.stability, r.accessibility, r.reconsolidation_count]
		);
	}
	const together = claimed.slice(0, 15);
	for (let i = 0; i < together.length; i++)
		for (const other of together.slice(i + 1)) await coActivate(q, together[i], other);
}

/** One co_activated link per pair, stored in id order: 0.3 new, +0.1 each time again, cap 1. */
const coActivate = (q: Q, a: string, b: string) =>
	q(
		`INSERT INTO brain_link (source_id, target_id, relation, strength, formed_by)
		 VALUES (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), 'co_activated', 0.3, 'retrieval')
		 ON CONFLICT (source_id, target_id, relation)
		 DO UPDATE SET strength = least(1, brain_link.strength + 0.1)`,
		[a, b]
	);

const text = (max: number) =>
	z
		.string()
		.max(max)
		.refine((s) => s.trim() !== '', 'empty');
const project = z.string().min(1).max(200);
const session = z.string().min(1).max(256).optional();
const id = z.string().uuid();

export const brainOps = [
	defineOp({
		name: 'brain.capture',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			"Remember something in the shared brain: writes one memory and its continuity note as one object (both or neither) and returns { memory, note }. text is the agent's own words, stored exactly; context says where it was learned; impact what it changed or taught. Kind and domain come from marker words unless given. importance: 0..1 or low/high. standing marks how the person wants us to work: always briefed, never fades.",
		input: z.object({
			text: text(65_536),
			context: z.string().max(32_768).default(''),
			impact: z.string().max(16_384).default(''),
			importance: z.union([z.number().min(0).max(1), z.enum(['low', 'high'])]).optional(),
			kind: z.enum(['episodic', 'semantic', 'procedural', 'prospective']).optional(),
			domain: z
				.enum(['foundational', 'identity', 'recurring', 'long-arc', 'topical', 'situational'])
				.optional(),
			tags: z.array(z.string().min(1).max(64)).max(32).default([]),
			standing: z.boolean().default(false),
			project: project.optional(),
			session
		}),
		run: async (ctx, i) => {
			await live(ctx);
			const guess = classify(i.text);
			const domain = i.domain ?? guess.domain;
			const { confidence, salience } = importance(i.importance, domain);
			const who = author(ctx);
			return tx(ctx, async (q) => {
				const [{ n }] = await q<{ n: number }>(
					`SELECT count(*)::int AS n FROM brain_memory WHERE state = 'active'`
				);
				const d = initialDynamics(n);
				const [m] = await q<{ id: string }>(
					`INSERT INTO brain_memory (content, content_at_encoding, context, impact, impact_source,
					 kind, domain, tags, confidence, salience, strength, stability, accessibility, standing,
					 project, session, agent, person)
					 VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
					 RETURNING id`,
					[
						i.text,
						i.context,
						i.impact,
						i.impact ? (ctx.user.agent ? 'agent' : 'person') : '',
						i.kind ?? guess.kind,
						domain,
						JSON.stringify(i.tags),
						confidence,
						salience,
						d.strength,
						d.stability,
						d.accessibility,
						i.standing,
						i.project ?? null,
						sessionOf(ctx, i.session),
						who.agent,
						who.person
					]
				);
				const [note] = await q<{ id: string }>(
					`INSERT INTO brain_note (memory_id, content, agent, person) VALUES ($1, $2, $3, $4)
					 RETURNING id`,
					[m.id, i.text, who.agent, who.person]
				);
				return { memory: m.id, note: note.id };
			});
		}
	}),
	defineOp({
		name: 'brain.get',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description:
			'One memory, whole, by its memory or note id. A corrected id names the current version; a forgotten one is not_found. Reading it reinforces it once per session and wakes it.',
		input: z.object({ id, session }),
		run: async (ctx, i) => {
			await live(ctx);
			return tx(ctx, async (q) => {
				const m = await current(q, i.id);
				await reinforce(q, sessionOf(ctx, i.session), [m.id]);
				const [row] = await q(
					`SELECT ${SHOWN}, n.id AS note FROM brain_memory m
					 LEFT JOIN brain_note n ON n.memory_id = m.id WHERE m.id = $1`,
					[m.id]
				);
				return row;
			});
		}
	}),
	defineOp({
		name: 'brain.recall',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description:
			'Find memories in the shared brain by their words (memory and impact). Returns { items }, best first, at most limit (default 16, max 50). Every memory returned is reinforced once per session and wakes if it was dormant; those returned together are linked co_activated. Archived memories never come back by words.',
		input: z.object({
			query: z.string().min(1).max(4096),
			limit: z.number().int().min(1).max(50).default(16),
			session
		}),
		run: async (ctx, i) => {
			await live(ctx);
			const words = searchWords(i.query);
			if (!words.length) return { items: [] };
			return tx(ctx, async (q) => {
				const items = await q<{ id: string }>(
					`SELECT ${SHOWN}, ts_rank(m.words, query) AS rank
					 FROM brain_memory m, to_tsquery('simple', $1) query
					 WHERE m.words @@ query AND m.state IN ('active', 'dormant')
					 ORDER BY rank DESC, m.created_at DESC LIMIT $2`,
					[words.join(' | '), i.limit]
				);
				await reinforce(
					q,
					sessionOf(ctx, i.session),
					items.map((m) => m.id)
				);
				return { items };
			});
		}
	}),
	defineOp({
		name: 'brain.correct',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Replace a memory with corrected words: either id of the pair corrects both. The new pair supersedes the old (kept, archived as corrected, unreachable by words); the old words are kept as a version. Impact carries over unless a new one is given. Returns { memory, note }.',
		input: z.object({ id, text: text(65_536), impact: z.string().max(16_384).optional() }),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			return tx(ctx, async (q) => {
				const old = await current(q, i.id);
				const impact = i.impact ?? old.impact;
				const guess = classify(i.text);
				const [m] = await q<{ id: string }>(
					`INSERT INTO brain_memory (content, content_at_encoding, context, impact, impact_source,
					 kind, domain, tags, confidence, salience, strength, stability, accessibility, standing,
					 supersedes, project, session, agent, person)
					 SELECT $2, $2, context, $3, CASE WHEN $4 THEN $5 ELSE impact_source END, $6, domain,
					   tags || '["correction"]'::jsonb, 0.92, greatest(salience, 0.75), strength, stability,
					   greatest(accessibility, 0.5), standing, id, project, session, $7, $8
					 FROM brain_memory WHERE id = $1 RETURNING id`,
					[
						old.id,
						i.text,
						impact,
						i.impact !== undefined,
						ctx.user.agent ? 'agent' : 'person',
						guess.kind,
						who.agent,
						who.person
					]
				);
				await q(
					`UPDATE brain_memory SET state = 'archived', archive_reason = 'corrected',
					 archived_at = now(), superseded_by = $2 WHERE id = $1`,
					[old.id, m.id]
				);
				const [note] = await q<{ id: string }>(
					`INSERT INTO brain_note (memory_id, content, agent, person) VALUES ($1, $2, $3, $4)
					 RETURNING id`,
					[m.id, i.text, who.agent, who.person]
				);
				await q(
					`UPDATE brain_note SET status = 'superseded', superseded_by = $2 WHERE memory_id = $1`,
					[old.id, note.id]
				);
				await q(
					`INSERT INTO brain_link (source_id, target_id, relation, strength, formed_by)
					 VALUES ($1, $2, 'supersedes', 1, 'correction')`,
					[m.id, old.id]
				);
				if (old.content !== i.text || old.impact !== impact)
					await q(
						`INSERT INTO brain_version (memory_id, num, content, impact, reason, agent, person)
						 VALUES ($1, 1, $2, $3, 'correction', $4, $5)`,
						[m.id, old.content, old.impact, who.agent, who.person]
					);
				return { memory: m.id, note: note.id };
			});
		}
	}),
	defineOp({
		name: 'brain.forget',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Forget a memory for good, by either id of its pair: it and every earlier version are archived as forgotten and never come back, by id or by words. Nothing is hard-deleted. An unknown id forgets nothing (not_found).',
		input: z.object({ id }),
		run: async (ctx, i) => {
			await live(ctx);
			return tx(ctx, async (q) => {
				const m = await current(q, i.id);
				const chain = await q<{ id: string }>(
					`WITH RECURSIVE back AS (
					   SELECT id, supersedes FROM brain_memory WHERE id = $1
					   UNION ALL SELECT p.id, p.supersedes FROM brain_memory p JOIN back ON p.id = back.supersedes)
					 SELECT id FROM back`,
					[m.id]
				);
				const ids = chain.map((c) => c.id);
				await q(
					`UPDATE brain_memory SET state = 'archived', archive_reason = 'forgotten',
					 archived_at = coalesce(archived_at, now()) WHERE id = ANY($1)`,
					[ids]
				);
				await q(`UPDATE brain_note SET status = 'forgotten' WHERE memory_id = ANY($1)`, [ids]);
				return { forgotten: ids.length };
			});
		}
	}),
	defineOp({
		name: 'brain.maintain',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'One maintenance cycle: decay on the lived clock. Accessibility falls as exp(-0.01 * e^(-3 * stability) * linkFactor * lived hours) over the hours since the last cycle; below 0.05 a memory goes dormant, below 0.01 it is archived (decay). Standing memories never fade. Writes no words and moves no beliefs; does not count as a lived day. Returns its stats.',
		input: z.object({}),
		run: async (ctx) =>
			tx(ctx, async (q) => {
				const now = new Date();
				const lived = new Set(
					(await q<{ day: string }>(`SELECT day::text AS day FROM brain_lived_day`)).map(
						(d) => d.day
					)
				);
				const [last] = await q<{ at: Date | null }>('SELECT max(at) AS at FROM brain_cycle');
				const windowH = last.at ? livedHours(new Date(last.at), now, lived) : Infinity;
				const rows = await q<Memory & { last_accessed: Date; links: number }>(
					`SELECT m.*, (SELECT count(*)::int FROM brain_link l
					   WHERE l.source_id = m.id OR l.target_id = m.id) AS links
					 FROM brain_memory m WHERE m.state IN ('active', 'dormant') AND NOT m.standing`
				);
				const stats = { seen: rows.length, changed: 0, dormant: 0, archived: 0 };
				for (const m of rows) {
					const ageH = livedHours(new Date(m.last_accessed), now, lived);
					const d = decayStep(m, { ageH, windowH, links: m.links });
					const same =
						d.accessibility === m.accessibility &&
						d.strength === m.strength &&
						d.stability === m.stability &&
						d.state === m.state;
					if (same) continue;
					stats.changed++;
					if (d.state !== m.state) stats[d.state as 'dormant' | 'archived']++;
					await q(
						`UPDATE brain_memory SET accessibility = $2, strength = $3, stability = $4, state = $5,
						 archive_reason = CASE WHEN $5 = 'archived' THEN 'decay' END,
						 archived_at = CASE WHEN $5 = 'archived' THEN now() END WHERE id = $1`,
						[m.id, d.accessibility, d.strength, d.stability, d.state]
					);
				}
				await q('INSERT INTO brain_cycle (stats) VALUES ($1)', [JSON.stringify(stats)]);
				return stats;
			})
	}),
	defineOp({
		name: 'brain.believe',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Move a belief by an explicit verdict; words alone never move one. With content and verdict hold: form a new belief at 0.4. With belief (its id): hold raises it by 0.05 (at most 0.99), retire sets it to 0 and keeps it, decline and not_now change nothing. Every change is kept in its revisions with the reason. Returns { belief, confidence }.',
		input: z.object({
			belief: id.optional(),
			content: text(16_384).optional(),
			verdict: z.enum(['hold', 'decline', 'retire', 'not_now']),
			reason: z.string().max(16_384).default('')
		}),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			if (!i.belief) {
				if (!i.content) throw new OpError(400, 'bad_input: content or belief');
				if (i.verdict !== 'hold') return { belief: null, confidence: null };
				const [b] = await ctx.db.query<{ id: string }>(
					`INSERT INTO brain_belief (content, confidence, agent, person) VALUES ($1, 0.4, $2, $3)
					 RETURNING id`,
					[i.content, who.agent, who.person]
				);
				return { belief: b.id, confidence: 0.4 };
			}
			const [b] = await ctx.db.query<{ confidence: number; status: string }>(
				'SELECT confidence, status FROM brain_belief WHERE id = $1',
				[i.belief]
			);
			if (!b) throw new OpError(404, 'not_found');
			if (b.status === 'retired') throw new OpError(400, 'bad_input: retired');
			if (i.verdict === 'decline' || i.verdict === 'not_now')
				return { belief: i.belief, confidence: b.confidence };
			const to =
				i.verdict === 'retire' ? 0 : Math.round(Math.min(0.99, b.confidence + 0.05) * 1e4) / 1e4;
			const revision = { at: new Date().toISOString(), from: b.confidence, to, verdict: i.verdict };
			await ctx.db.query(
				`UPDATE brain_belief SET confidence = $2, status = $3, last_revised = now(),
				 last_challenged = now(), revisions = revisions || $4::jsonb WHERE id = $1`,
				[
					i.belief,
					to,
					i.verdict === 'retire' ? 'retired' : 'active',
					JSON.stringify([{ ...revision, reason: i.reason, ...who }])
				]
			);
			return { belief: i.belief, confidence: to };
		}
	}),
	defineOp({
		name: 'brain.handoff',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			"Leave a handoff for whoever picks the project up next: exact prose, kept as written. One active per project and session (a new one supersedes this session's last); at most 8 active per project, the oldest retired. Returns { handoff }.",
		input: z.object({ project, text: text(16_384), session }),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			return tx(ctx, async (q) => {
				await q('SELECT pg_advisory_xact_lock(hashtext($1))', [`brain_handoff:${i.project}`]);
				const s = sessionOf(ctx, i.session);
				await q(
					`UPDATE brain_handoff SET status = 'superseded'
					 WHERE project = $1 AND session = $2 AND status = 'active'`,
					[i.project, s]
				);
				const [h] = await q<{ id: string }>(
					`INSERT INTO brain_handoff (project, session, text, agent, person)
					 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
					[i.project, s, i.text, who.agent, who.person]
				);
				await q(
					`UPDATE brain_handoff SET status = 'retired' WHERE id IN (
					   SELECT id FROM brain_handoff WHERE project = $1 AND status = 'active'
					   ORDER BY seq DESC OFFSET 8)`,
					[i.project]
				);
				return { handoff: h.id };
			});
		}
	}),
	defineOp({
		name: 'brain.journal',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description: 'Write a journal entry: verbatim, never changed by any pass. Returns { journal }.',
		input: z.object({ text: text(16_384), mood: z.string().max(200).default(''), session }),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			const [j] = await ctx.db.query<{ id: string }>(
				`INSERT INTO brain_journal (text, mood, session, agent, person)
				 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
				[i.text, i.mood, sessionOf(ctx, i.session), who.agent, who.person]
			);
			return { journal: j.id };
		}
	}),
	defineOp({
		name: 'brain.mail',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			"Leave a note between the agents and the person, verbatim. An agent's note has a kind (made, noticed, worried, disagree, question, pickup); a person's has none. Nobody writes as someone else: the author comes from the token. Returns { mail }.",
		input: z.object({
			kind: z.enum(['made', 'noticed', 'worried', 'disagree', 'question', 'pickup']).optional(),
			text: text(8_192),
			in_reply_to: id.optional(),
			session
		}),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			const by = ctx.user.agent ? 'agent' : 'person';
			if (by === 'agent' && !i.kind) throw new OpError(400, 'bad_input: kind');
			const [m] = await ctx.db.query<{ id: string }>(
				`INSERT INTO brain_mail (kind, text, author, in_reply_to, session, agent, person)
				 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
				[
					by === 'agent' ? i.kind : '',
					i.text,
					by,
					i.in_reply_to ?? null,
					sessionOf(ctx, i.session),
					who.agent,
					who.person
				]
			);
			return { mail: m.id };
		}
	})
];
