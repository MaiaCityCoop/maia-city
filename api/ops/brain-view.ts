// I-102 The Brain view's reads: the brain's counts and one list per kind, from Brain 1's tables
// (brain-contract.md). Read only: nothing here marks a day lived, reinforces or delivers. A memory's
// detail is Brain 1's brain.get. Field names are the tables' own, as brain.get returns them.
import * as z from 'zod';
import { defineOp } from './registry';

const NOT_ARCHIVED = `m.state <> 'archived'`;
/** Links count both ways, as decay and recall walk them. */
const LINKS = `(SELECT count(*) FROM brain_link l WHERE l.source_id = m.id OR l.target_id = m.id)::int`;
/** I-145: its memory asks about it: a question of the brain's names it. */
const ASKED = `EXISTS (SELECT 1 FROM brain_question q WHERE q.target_id = m.id)`;
const MEMORY = `m.id, left(m.content, 280) AS content, m.impact, m.kind, m.domain, m.state, m.standing,
	m.lesson, m.project, m.agent, m.person, m.created_at, m.access_count, m.strength, m.stability,
	m.accessibility, ${LINKS} AS links, ${ASKED} AS asked`;
const FILTER = {
	all: NOT_ARCHIVED,
	standing: `${NOT_ARCHIVED} AND m.standing`,
	lessons: `${NOT_ARCHIVED} AND m.lesson`,
	asked: `${NOT_ARCHIVED} AND ${ASKED}`,
	dormant: `m.state = 'dormant'`
};
const SORT = {
	newest: 'm.created_at DESC',
	oldest: 'm.created_at ASC',
	easiest: 'm.accessibility DESC, m.created_at DESC',
	strongest: 'm.strength DESC, m.created_at DESC',
	connected: 'links DESC, m.created_at DESC',
	recalled: 'm.access_count DESC, m.created_at DESC'
};
/** I-114: what waits on a person is an agent's question nobody has answered yet, not every note. */
const WAITING = `a.author = 'agent' AND a.kind = 'question'
	AND NOT EXISTS (SELECT 1 FROM brain_mail r WHERE r.in_reply_to = a.id)`;
/** I-114: the day-by-day log: what the brain kept, wrote, believed and handed on, and its upkeep. */
const LOG = `SELECT * FROM (
	SELECT created_at AS at, CASE WHEN lesson THEN 'lesson' ELSE 'memory' END AS kind, id, left(content, 160) AS text, agent, person FROM brain_memory
	UNION ALL SELECT created_at, 'journal', id, left(text, 160), agent, person FROM brain_journal
	UNION ALL SELECT created_at, 'note', id, left(text, 160), agent, person FROM brain_mail
	UNION ALL SELECT created_at, 'handoff', id, left(text, 160), agent, person FROM brain_handoff
	UNION ALL SELECT coalesce(last_revised, created_at), 'belief', id, left(content, 160), agent, person FROM brain_belief
	UNION ALL SELECT at, 'upkeep', id, stats::text, '', '' FROM brain_cycle
) e ORDER BY at DESC, id`;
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
	// I-114: the list shows what the count counts: active handoffs.
	handoffs: () =>
		`SELECT id, project, session, text, status, agent, person, created_at FROM brain_handoff
		 WHERE status = 'active' ORDER BY seq DESC`,
	// I-114: an agent's questions, open ones first, each with the person's answer once given.
	questions: () =>
		`SELECT a.id, a.text, a.agent, a.person, a.created_at, r.text AS answer, r.created_at AS answered_at
		 FROM brain_mail a LEFT JOIN LATERAL (SELECT text, created_at FROM brain_mail
		   WHERE in_reply_to = a.id ORDER BY seq LIMIT 1) r ON true
		 WHERE a.author = 'agent' AND a.kind = 'question'
		 ORDER BY (r.text IS NULL) DESC, a.seq DESC`,
	log: () => LOG,
	// I-114: the brain's quiet hours: every upkeep cycle and what it did.
	hours: () => `SELECT id, at, stats FROM brain_cycle ORDER BY at DESC`
};

export const brainViewOps = [
	defineOp({
		name: 'brain.summary',
		kind: 'query',
		role: 'admin',
		description:
			"The shared brain's counts for the Brain view: memories by state (active, dormant, archived) and how many are standing, lessons and asked about (I-145), links, active beliefs, journal entries, notes (and how many wait on a person: an agent's question nobody answered, I-114), active handoffs, the newest memory's time and the last upkeep cycle. Reads only.",
		input: z.object({}),
		run: async (ctx) => {
			const [r] = await ctx.db.query<Record<string, number | string | null>>(
				`SELECT
				 (SELECT count(*) FILTER (WHERE state = 'active') FROM brain_memory)::int AS active,
				 (SELECT count(*) FILTER (WHERE state = 'dormant') FROM brain_memory)::int AS dormant,
				 (SELECT count(*) FILTER (WHERE state = 'archived') FROM brain_memory)::int AS archived,
				 (SELECT count(*) FILTER (WHERE standing AND state <> 'archived') FROM brain_memory)::int AS standing,
				 (SELECT count(*) FILTER (WHERE lesson AND state <> 'archived') FROM brain_memory)::int AS lessons,
				 (SELECT count(*) FROM brain_memory m WHERE ${NOT_ARCHIVED} AND ${ASKED})::int AS asked,
				 (SELECT count(*) FROM brain_link)::int AS links,
				 (SELECT count(*) FROM brain_belief WHERE status = 'active')::int AS beliefs,
				 (SELECT count(*) FROM brain_journal)::int AS journal,
				 (SELECT count(*) FROM brain_mail)::int AS notes,
				 (SELECT count(*) FROM brain_mail WHERE author = 'agent' AND kind = 'question')::int AS questions,
				 (SELECT count(*) FROM brain_cycle)::int AS hours,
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
					lessons: r.lessons,
					asked: r.asked
				},
				links: r.links,
				beliefs: r.beliefs,
				journal: r.journal,
				notes: { total: r.notes, waiting: r.waiting },
				questions: r.questions,
				hours: r.hours,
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
			'One page of the shared brain for the Brain view: memories (not archived; filter all, lessons, standing, asked (a question of the brain names it) or dormant; sort newest, oldest, recalled, connected, easiest (most accessible) or strongest; content cut to 280 characters, with its link count and asked), active beliefs (with the memory each rests on), journal, notes (newest first, waiting marks an agent question nobody answered), handoffs (active ones), questions (open ones first, with the answer), log (every memory, lesson, journal entry, note, handoff, belief and upkeep cycle, newest first) or hours (upkeep cycles with their stats). Returns { kind, items, next }; pass next back as cursor for the following page. Reads only.',
		input: z.object({
			kind: z.enum([
				'memories',
				'beliefs',
				'journal',
				'notes',
				'handoffs',
				'questions',
				'log',
				'hours'
			]),
			filter: z.enum(['all', 'lessons', 'standing', 'asked', 'dormant']).default('all'),
			sort: z
				.enum(['newest', 'oldest', 'recalled', 'connected', 'easiest', 'strongest'])
				.default('newest'),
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
