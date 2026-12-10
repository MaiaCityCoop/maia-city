// I-112 The brain asks; only the agent answers (spec brain-engine.md 7.5 and 7.6). Upkeep puts
// questions on faded memories with nothing written about them (what did it teach; for a fact,
// is it still true), on new memories with no impact (what did it change) and on beliefs not
// held again for 30 lived days. The engine words only the question, never an answer. An answer's
// words are kept on its question whatever the verdict.
import { UPKEEP } from '../brain/consolidate';
import { livedHours } from '../brain/laws';
import type { Q } from './brain-store';

export const ASK = {
	perCycle: { fading: 2, impact: 2, reaffirm: 1 },
	newest: 40,
	reaffirmAfterLivedH: 30 * 24,
	timesShown: 3,
	excerpt: 160
} as const;

const PROMPT = {
	lesson: 'This is fading. What did it teach you?',
	fact: 'This is fading. Is it still true?',
	impact: 'What did this change, or what did it teach?',
	reaffirm: 'Do you still hold this?'
} as const;

const open = (q: Q, kind: keyof typeof PROMPT, target: string) =>
	q(
		`INSERT INTO brain_question (kind, target_id, prompt) VALUES ($1, $2, $3)
		 ON CONFLICT DO NOTHING`,
		[kind, target, PROMPT[kind]]
	);

/** Asks what is due this cycle and lets lapsed questions go. Returns how many were asked. */
export async function askPass(q: Q, now: Date, lived: Set<string>) {
	// Lapsed: past their time, shown enough, or about something no longer live.
	await q(
		`UPDATE brain_question s SET answered_at = now(), verdict = 'expired'
		 WHERE answered_at IS NULL AND (expires_at < now() OR NOT EXISTS (
		   SELECT 1 FROM brain_memory m WHERE m.id = s.target_id AND m.state <> 'archived'
		   UNION ALL SELECT 1 FROM brain_belief b WHERE b.id = s.target_id AND b.status = 'active'))`
	);
	let asked = 0;
	// Faded memories nobody wrote about, faintest first, each asked once ever.
	const fading = await q<{ id: string; kind: string; created_at: string }>(
		`SELECT m.id, m.kind, m.created_at FROM brain_memory m
		 WHERE m.state = 'active' AND NOT m.standing AND NOT m.lesson AND m.agent <> ''
		   AND btrim(m.impact) = '' AND m.accessibility < $1
		   AND NOT EXISTS (SELECT 1 FROM brain_question s WHERE s.target_id = m.id
		     AND s.kind IN ('lesson', 'fact'))
		 ORDER BY m.accessibility, m.created_at LIMIT 50`,
		[UPKEEP.teachBelow]
	);
	const due = fading
		.filter((m) => livedHours(new Date(m.created_at), now, lived) >= UPKEEP.teachAfterLivedH)
		.slice(0, ASK.perCycle.fading);
	// I-244: their open impact questions go in one statement; the new question replaces them.
	if (due.length)
		await q(
			`DELETE FROM brain_question WHERE target_id = ANY($1::uuid[]) AND kind = 'impact'
			 AND answered_at IS NULL`,
			[due.map((m) => m.id)]
		);
	for (const m of due) await open(q, m.kind === 'semantic' ? 'fact' : 'lesson', m.id);
	asked += due.length;
	// New memories with no impact, among the newest; never one already asked about.
	const fresh = await q<{ id: string }>(
		`SELECT m.id FROM (SELECT id, impact, created_at FROM brain_memory WHERE state = 'active' AND NOT standing
		   AND NOT lesson AND agent <> '' ORDER BY created_at DESC LIMIT $1) m
		 WHERE btrim(m.impact) = ''
		   AND NOT EXISTS (SELECT 1 FROM brain_question s WHERE s.target_id = m.id)
		 ORDER BY m.created_at DESC LIMIT $2`,
		[ASK.newest, ASK.perCycle.impact]
	);
	for (const m of fresh) await open(q, 'impact', m.id);
	// Beliefs not held again for 30 lived days, least recently first, one at a time.
	const beliefs = await q<{ id: string; last_challenged: string }>(
		`SELECT b.id, b.last_challenged FROM brain_belief b WHERE b.status = 'active'
		   AND NOT EXISTS (SELECT 1 FROM brain_question s WHERE s.target_id = b.id
		     AND s.answered_at IS NULL)
		 ORDER BY b.last_challenged LIMIT 20`
	);
	const stale = beliefs.find(
		(b) => livedHours(new Date(b.last_challenged), now, lived) >= ASK.reaffirmAfterLivedH
	);
	if (stale) await open(q, 'reaffirm', stale.id);
	return asked + fresh.length + (stale ? 1 : 0);
}

/** The one question a wake shows: least shown, oldest first, with the words it is about. */
export async function nextQuestion(q: Q) {
	const [s] = await q<{ id: string; kind: string; target_id: string; prompt: string }>(
		`UPDATE brain_question SET surfaced = surfaced + 1 WHERE id = (
		   SELECT id FROM brain_question WHERE answered_at IS NULL AND expires_at > now()
		     AND surfaced < $1 ORDER BY surfaced, created_at LIMIT 1)
		 RETURNING id, kind, target_id, prompt`,
		[ASK.timesShown]
	);
	if (!s) return null;
	// The excerpt is read now, so forgotten words never show.
	const [about] = await q<{ text: string }>(
		`SELECT left(content, $2) AS text FROM brain_memory WHERE id = $1 AND state <> 'archived'
		 UNION ALL SELECT left(content, $2) FROM brain_belief WHERE id = $1 AND status = 'active'`,
		[s.target_id, ASK.excerpt]
	);
	if (!about) return null;
	return { id: s.target_id, question: s.id, kind: s.kind, text: s.prompt, about: about.text };
}

/**
 * Keeps an answer's words on the open questions about a target. With a verdict they close;
 * without one (on a belief or a fact) they stay open, as the source does.
 */
export async function answer(
	q: Q,
	target: string,
	verdict: string,
	text: string,
	who: { agent: string; person: string }
) {
	await q(
		`UPDATE brain_question SET answer = $3, agent = $4, person = $5,
		   answered_at = CASE WHEN $2 = '' THEN NULL ELSE now() END,
		   verdict = nullif($2, '')
		 WHERE target_id = $1 AND answered_at IS NULL`,
		[target, verdict, text, who.agent, who.person]
	);
}
