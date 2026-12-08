// I-102 The Brain view's reads: the brain's counts and one list per kind, from Brain 1's tables
// (brain-contract.md). Read only: nothing here marks a day lived, reinforces or delivers. A memory's
// detail is Brain 1's brain.get. Field names are the tables' own, as brain.get returns them.
import * as z from 'zod';
import { defineOp } from './registry';

const NOT_ARCHIVED = `m.state <> 'archived'`;
/** Links count both ways, as decay and recall walk them. */
const LINKS = `(SELECT count(*) FROM brain_link l WHERE l.source_id = m.id OR l.target_id = m.id)::int`;
const MEMORY = `m.id, left(m.content, 280) AS content, m.impact, m.kind, m.domain, m.state, m.standing,
	m.lesson, m.project, m.agent, m.person, m.created_at, m.access_count, m.strength, m.stability,
	m.accessibility, ${LINKS} AS links`;
const FILTER = {
	all: NOT_ARCHIVED,
	standing: `${NOT_ARCHIVED} AND m.standing`,
	lessons: `${NOT_ARCHIVED} AND m.lesson`,
	dormant: `m.state = 'dormant'`
};
const SORT = {
	newest: 'm.created_at DESC',
	strongest: 'm.strength DESC, m.created_at DESC',
	connected: 'links DESC, m.created_at DESC',
	recalled: 'm.access_count DESC, m.created_at DESC'
};
/** Agent notes nobody answered yet wait on a person. */
const WAITING = `a.author = 'agent' AND NOT EXISTS (SELECT 1 FROM brain_mail r WHERE r.in_reply_to = a.id)`;
const LIST = {
	memories: (f: keyof typeof FILTER, s: keyof typeof SORT) =>
		`SELECT ${MEMORY} FROM brain_memory m WHERE ${FILTER[f]} ORDER BY ${SORT[s]}`,
	beliefs: () =>
		`SELECT b.id, b.content, b.confidence, b.status, jsonb_array_length(b.revisions)::int AS revisions,
		 b.last_revised, b.agent, b.person, b.created_at,
		 CASE WHEN m.id IS NULL THEN NULL ELSE jsonb_build_object('id', m.id, 'content', left(m.content, 120)) END AS rests_on
		 FROM brain_belief b LEFT JOIN brain_memory m ON m.id = b.rests_on
		 WHERE b.status = 'active' ORDER BY b.confidence DESC, b.created_at DESC`,
	journal: () =>
		`SELECT id, text, mood, agent, person, created_at FROM brain_journal ORDER BY seq DESC`,
	notes: () =>
		`SELECT a.id, a.kind, a.text, a.author, a.in_reply_to, a.agent, a.person, a.created_at,
		 a.read_at, ${WAITING} AS waiting FROM brain_mail a ORDER BY a.seq DESC`,
	handoffs: () =>
		`SELECT id, project, session, text, status, agent, person, created_at FROM brain_handoff
		 ORDER BY (status = 'active') DESC, seq DESC`
};

export const brainViewOps = [
	defineOp({
		name: 'brain.summary',
		kind: 'query',
		role: 'admin',
		description:
			"The shared brain's counts for the Brain view: memories by state (active, dormant, archived) and how many are standing and lessons, links, active beliefs, journal entries, notes (and how many wait on a person: an agent's note nobody answered), active handoffs, the newest memory's time and the last upkeep cycle. Reads only.",
		input: z.object({}),
		run: async (ctx) => {
			const [r] = await ctx.db.query<Record<string, number | string | null>>(
				`SELECT
				 (SELECT count(*) FILTER (WHERE state = 'active') FROM brain_memory)::int AS active,
				 (SELECT count(*) FILTER (WHERE state = 'dormant') FROM brain_memory)::int AS dormant,
				 (SELECT count(*) FILTER (WHERE state = 'archived') FROM brain_memory)::int AS archived,
				 (SELECT count(*) FILTER (WHERE standing AND state <> 'archived') FROM brain_memory)::int AS standing,
				 (SELECT count(*) FILTER (WHERE lesson AND state <> 'archived') FROM brain_memory)::int AS lessons,
				 (SELECT count(*) FROM brain_link)::int AS links,
				 (SELECT count(*) FROM brain_belief WHERE status = 'active')::int AS beliefs,
				 (SELECT count(*) FROM brain_journal)::int AS journal,
				 (SELECT count(*) FROM brain_mail)::int AS notes,
				 (SELECT count(*) FROM brain_mail a WHERE ${WAITING})::int AS waiting,
				 (SELECT count(*) FROM brain_handoff WHERE status = 'active')::int AS handoffs,
				 (SELECT max(created_at) FROM brain_memory) AS newest_at,
				 (SELECT max(at) FROM brain_cycle) AS last_cycle_at`
			);
			return {
				memories: {
					active: r.active,
					dormant: r.dormant,
					archived: r.archived,
					standing: r.standing,
					lessons: r.lessons
				},
				links: r.links,
				beliefs: r.beliefs,
				journal: r.journal,
				notes: { total: r.notes, waiting: r.waiting },
				handoffs: r.handoffs,
				newest_at: r.newest_at,
				last_cycle_at: r.last_cycle_at
			};
		}
	}),
	defineOp({
		name: 'brain.list',
		kind: 'query',
		role: 'admin',
		description:
			'One page of the shared brain for the Brain view: memories (not archived; filter all, standing, lessons or dormant; sort newest, strongest, connected or recalled; content cut to 280 characters, with its link count), active beliefs (with the memory each rests on), journal, notes (newest first, waiting marks an agent note nobody answered) or handoffs (active first). Returns { kind, items, next }; pass next back as cursor for the following page. Reads only.',
		input: z.object({
			kind: z.enum(['memories', 'beliefs', 'journal', 'notes', 'handoffs']),
			filter: z.enum(['all', 'standing', 'lessons', 'dormant']).default('all'),
			sort: z.enum(['newest', 'strongest', 'connected', 'recalled']).default('newest'),
			limit: z.number().int().min(1).max(200).default(60),
			cursor: z.string().regex(/^\d+$/).optional()
		}),
		run: async (ctx, i) => {
			const offset = Number(i.cursor ?? 0);
			const rows = await ctx.db.query(`${LIST[i.kind](i.filter, i.sort)} LIMIT $1 OFFSET $2`, [
				i.limit + 1,
				offset
			]);
			const more = rows.length > i.limit;
			return {
				kind: i.kind,
				items: rows.slice(0, i.limit),
				next: more ? String(offset + i.limit) : null
			};
		}
	}),
	defineOp({
		name: 'brain.graph',
		kind: 'query',
		role: 'admin',
		description:
			"The shared brain as a graph for the Brain view's map (I-113): every memory that is not archived, the most reachable first, at most limit (default 600, max 2000), with its kind, state, standing, lesson, strength, stability, accessibility, last_accessed and its first words (60 characters, for naming regions); and every link between them (s, t, relation, w). No full content. Reads only.",
		input: z.object({ limit: z.number().int().min(1).max(2000).default(600) }),
		run: async (ctx, i) => {
			const nodes = await ctx.db.query<{ id: string }>(
				`SELECT m.id, m.kind, m.state, m.standing, m.lesson, m.strength, m.stability,
				 m.accessibility, m.last_accessed, left(m.content, 60) AS words
				 FROM brain_memory m WHERE ${NOT_ARCHIVED}
				 ORDER BY m.accessibility DESC, m.created_at DESC LIMIT $1`,
				[i.limit]
			);
			const links = await ctx.db.query(
				`SELECT l.source_id AS s, l.target_id AS t, l.relation, l.strength AS w FROM brain_link l
				 WHERE l.source_id = ANY($1::uuid[]) AND l.target_id = ANY($1::uuid[])`,
				[nodes.map((n) => n.id)]
			);
			return { nodes, links };
		}
	})
];
