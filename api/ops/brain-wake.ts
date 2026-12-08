// I-99: what a session wakes with and what a message brings up, as structured items. The client
// renders the text, so every recalled word passes its one quoting function (I-100).
import * as z from 'zod';
import { searchWords } from '../brain/laws';
import { nextQuestion } from './brain-ask';
import { uncommon } from './brain-recall';
import { live, sessionOf, type Q } from './brain-store';
import { defineOp, type OpContext } from './registry';

type Row = {
	id: string;
	text: string;
	at: string;
	project: string | null;
	agent: string;
	person: string;
	weight?: number;
};

/** Only a person signs: agent is empty when the person wrote it themselves. */
const item = ({ agent, person, ...row }: Row) => ({
	...row,
	signed_by: agent === '' ? person : null
});

const COLUMNS = 'id, created_at AS at, agent, person';
const here = 'project IS NOT DISTINCT FROM coalesce($1, project) OR project IS NULL';

/** The wake of one session. Replies stay waiting until brain.shown says they were shown. */
export async function wakeFor(ctx: OpContext, session: string, project: string | null) {
	await live(ctx);
	const read = async (sql: string, params: unknown[] = []) =>
		(await ctx.db.query<Row>(sql, params)).map(item);
	// This session's own handoff first, else the newest of the project however old (I-109: a
	// long weekend must not leave a session without one); then the other sessions' of 72 hours.
	const [first = null] = await read(
		`SELECT ${COLUMNS}, text, project FROM brain_handoff
		 WHERE status = 'active' AND (${here})
		 ORDER BY (session = $2) DESC, seq DESC LIMIT 1`,
		[project, session]
	);
	const recent = await read(
		`SELECT ${COLUMNS}, text, project FROM brain_handoff
		 WHERE status = 'active' AND (${here}) AND id IS DISTINCT FROM $2
		   AND created_at > now() - interval '72 hours'
		 ORDER BY seq DESC LIMIT 7`,
		[project, first?.id ?? null]
	);
	const handoffs = first ? [first, ...recent] : [];
	// I-109: forming beliefs too (an agent's start at 0.4); the client marks them still forming.
	const beliefs = await read(
		`SELECT ${COLUMNS}, content AS text, NULL AS project, confidence AS weight FROM brain_belief
		 WHERE status = 'active' AND confidence > 0 ORDER BY confidence DESC LIMIT 6`
	);
	const changing = await read(
		`SELECT ${COLUMNS}, impact AS text, project FROM brain_memory
		 WHERE state <> 'archived' AND impact <> '' AND (${here})
		 ORDER BY created_at DESC LIMIT 5`,
		[project]
	);
	// I-109: a person's rules first, so newer agent-marked ones never push them out of the briefing.
	const standing = await read(
		`SELECT ${COLUMNS}, content AS text, project FROM brain_memory
		 WHERE standing AND state <> 'archived' AND (${here})
		 ORDER BY (agent = '') DESC, created_at DESC LIMIT 10`,
		[project]
	);
	const replies = await read(
		`SELECT ${COLUMNS}, text, NULL AS project FROM brain_mail
		 WHERE author = 'person' AND delivered_at IS NULL ORDER BY seq LIMIT 3`
	);
	const [journal] = await read(
		`SELECT ${COLUMNS}, text, NULL AS project FROM brain_journal
		 WHERE created_at > now() - interval '3 days' ORDER BY seq DESC LIMIT 1`
	);
	const [handoff = null, ...others] = handoffs;
	// I-112: the one question the memory has for the agent, if any.
	const question = await nextQuestion(((sql: string, params?: unknown[]) =>
		ctx.db.query(sql, params)) as Q);
	return {
		person: ctx.user.name,
		handoff,
		handoffs: others,
		beliefs,
		changing,
		standing,
		replies,
		journal: journal ?? null,
		question
	};
}

/** I-109: left out, the MCP session of the call: the one brain.handoff writes under by default. */
const session = z.string().min(1).max(256).optional();
const project = z.string().min(1).max(200);

export const wakeOps = [
	defineOp({
		name: 'brain.shown',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			"Say which of the person's replies (their ids) you have now shown or read: they stop coming back in the briefing.",
		input: z.object({ ids: z.array(z.string().uuid()).min(1).max(10) }),
		run: async (ctx, i) => {
			const rows = await ctx.db.query(
				`UPDATE brain_mail SET delivered_at = now()
				 WHERE id = ANY($1::uuid[]) AND author = 'person' AND delivered_at IS NULL RETURNING id`,
				[i.ids]
			);
			return { shown: rows.length };
		}
	}),
	defineOp({
		name: 'brain.wake',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description:
			"What a session wakes with, as structured items, never text: its own handoff (else the newest of the project) and other sessions', beliefs (forming ones too), newest impacts, standing rules, the person's unseen replies (until brain.shown marks them), the latest journal entry and one open question the memory asks (id is what it is about; answer it with brain.reflect). Items of the project and items of no project. session defaults to this MCP session, the one brain.handoff writes under. signed_by names a person, never an agent.",
		input: z.object({ session, project }),
		run: (ctx, i) => wakeFor(ctx, sessionOf(ctx, i.session), i.project)
	}),
	defineOp({
		name: 'brain.cue',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description:
			'Memories that may bear on a message, as structured items: at most 10, of the project or of no project, each sharing at least two words with it (no meaning search yet); kind says whether it is a distilled lesson. Nothing is reinforced.',
		input: z.object({ session, project, prompt: z.string().max(4096) }),
		run: async (ctx, i) => {
			await live(ctx);
			const asked = searchWords(i.prompt);
			if (asked.length < 4) return { items: [] };
			// Two shared words count only when they are uncommon in the brain (I-111, B14).
			const words = await uncommon(((sql, p) => ctx.db.query(sql, p)) as Q, asked);
			if (words.length < 2) return { items: [] };
			const rows = await ctx.db.query<Row & { kind: string; standing: boolean }>(
				`SELECT ${COLUMNS}, project, standing, content AS text,
				   CASE WHEN lesson THEN 'lesson' ELSE 'memory' END AS kind
				 FROM (SELECT *, (SELECT count(*) FROM unnest($2::text[]) w
				         WHERE m.words @@ to_tsquery('simple', w)) AS hits
				       FROM brain_memory m WHERE state IN ('active', 'dormant')) m
				 WHERE hits >= 2 AND (${here})
				 ORDER BY hits DESC, created_at DESC LIMIT 10`,
				[i.project, words]
			);
			return { items: rows.map(item) };
		}
	})
];
