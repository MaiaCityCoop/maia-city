// I-98 Brain 2: recall by words and by meaning (spec brain-engine.md sections 5 and 6). Words
// come from the `words` full-text column, meaning from passage vectors; the lists are fused by
// reciprocal rank, activation spreads two hops over links, then results are filtered and cut.
// Meaning is a rebuildable cache: with no embedder, or a failing one, recall ranks by words.
import { config } from '../config';
import { attestedEmbeddings } from '../ai';
import { configureEmbedder, embedAll, getEmbedder, sized } from '../brain/embed';
import { searchWords } from '../brain/laws';
import { passages, PASSAGE, SOURCE_HASH_SQL } from '../brain/passages';
import { FUSION, fuse, meaningOrder, order, spread, type Link, type Node } from '../brain/rank';
import type { Q } from './brain-store';

/** Words held by more than this share of live memories are cut, once there are this many. */
export const COMMON = { share: 0.25, from: 100 } as const;
/** How deep each list is read before fusion. */
export const DEPTH = { words: 30, dormant: 10 } as const;
/** How many unindexed memories one recall embeds before ranking. */
export const INDEX = { perRecall: 8 } as const;

configureEmbedder(() => {
	const { apiKey, model, dims } = config.embed;
	return apiKey ? sized(model, dims, attestedEmbeddings(apiKey, model, dims)) : null;
});

const toVector = (v: number[]) => `[${v.join(',')}]`;

/**
 * Embeds the passages of these memories that have no vector of their current words for the
 * embedder's model, and drops vectors of words they no longer have. Never throws: a failure
 * leaves meaning to the next indexing, and words work meanwhile.
 */
export async function indexPassages(q: Q, ids: string[]): Promise<number> {
	const e = getEmbedder();
	if (!e || !ids.length) return 0;
	await q('SAVEPOINT brain_index');
	try {
		const rows = await q<{ id: string; content: string; impact: string; impact_source: string }>(
			`SELECT id, content, impact, impact_source FROM brain_memory
			 WHERE id = ANY($1::uuid[]) AND state <> 'archived'`,
			[ids]
		);
		const have = await q<{ item_id: string; part: number; text_hash: string }>(
			'SELECT item_id, part, text_hash FROM brain_passage WHERE item_id = ANY($1::uuid[]) AND model = $2',
			[ids, e.model]
		);
		const known = new Set(have.map((h) => `${h.item_id}:${h.part}:${h.text_hash}`));
		const want = rows.flatMap((m) =>
			passages(m.content, m.impact_source ? m.impact : '').map((p) => ({ ...p, id: m.id }))
		);
		const keep = new Set(want.map((p) => `${p.id}:${p.part}:${p.hash}`));
		for (const h of have.filter((h) => !keep.has(`${h.item_id}:${h.part}:${h.text_hash}`)))
			await q('DELETE FROM brain_passage WHERE item_id = $1 AND model = $2 AND part = $3', [
				h.item_id,
				e.model,
				h.part
			]);
		const missing = want.filter((p) => !known.has(`${p.id}:${p.part}:${p.hash}`));
		const got = await embedAll(missing.map((p) => p.text));
		let n = 0;
		for (const [k, p] of missing.entries()) {
			const v = got?.vectors[k];
			if (!v) continue;
			await q(
				`INSERT INTO brain_passage (item_id, model, part, text_hash, dims, embedding)
				 VALUES ($1, $2, $3, $4, $6, $5::vector)
				 ON CONFLICT (item_id, model, part)
				 DO UPDATE SET text_hash = EXCLUDED.text_hash, dims = EXCLUDED.dims,
				   embedding = EXCLUDED.embedding, at = now()`,
				[p.id, e.model, p.part, p.hash, toVector(v), v.length]
			);
			n++;
		}
		await q('RELEASE SAVEPOINT brain_index');
		return n;
	} catch {
		await q('ROLLBACK TO SAVEPOINT brain_index');
		return 0;
	}
}

/**
 * Memories with no vector yet for the embedder's model, newest first: recall indexes a few of
 * them each time (within the embed budget), so meaning catches up without holding any write.
 */
export async function indexPending(q: Q, max: number = INDEX.perRecall): Promise<number> {
	const e = getEmbedder();
	if (!e) return 0;
	const rows = await q<{ id: string }>(
		`SELECT m.id FROM brain_memory m WHERE m.state <> 'archived' AND (
		   NOT EXISTS (SELECT 1 FROM brain_passage p WHERE p.item_id = m.id AND p.model = $1
		     AND p.part = 0 AND p.text_hash = ${SOURCE_HASH_SQL('m.content')})
		   OR (m.impact_source <> '' AND m.impact ~ '\\S' AND NOT EXISTS (
		     SELECT 1 FROM brain_passage p WHERE p.item_id = m.id AND p.model = $1
		     AND p.part = $3 AND p.text_hash = ${SOURCE_HASH_SQL('m.impact')})))
		 ORDER BY m.created_at DESC LIMIT $2`,
		[e.model, max, PASSAGE.lesson]
	);
	return indexPassages(
		q,
		rows.map((r) => r.id)
	);
}

type Hit = { id: string; best: number; vectors: number };

/** Every live memory's best passage cosine to the query vector: scope first, then top-k. */
async function meaningList(q: Q, model: string, vector: number[]): Promise<Hit[]> {
	const rows = await q<Hit>(
		`SELECT p.item_id AS id, max(1 - (p.embedding <=> $2::vector)) AS best, count(*)::int AS vectors
		 FROM brain_passage p JOIN brain_memory m ON m.id = p.item_id
		 WHERE p.model = $1 AND m.state IN ('active', 'dormant')
		   AND p.text_hash = ${SOURCE_HASH_SQL(`CASE WHEN p.part = $3 THEN m.impact ELSE m.content END`)}
		 GROUP BY p.item_id`,
		[model, toVector(vector), PASSAGE.lesson]
	);
	return meaningOrder(rows.map((r) => ({ ...r, best: Number(r.best) })));
}

/**
 * The words list: active best first (30), then dormant (10). With meaning running and enough
 * memories, words held by more than a quarter of them are cut, except for memories meaning
 * cannot search (no vector of the model), which are still searched with every word.
 */
async function wordsList(q: Q, query: string, model: string | null): Promise<string[]> {
	const all = searchWords(query);
	if (!all.length) return [];
	const cut = model ? await uncommon(q, all) : all;
	const tsq = (ws: string[]) => ws.join(' | ');
	const rows = await q<{ id: string; rank: number; state: string }>(
		`SELECT m.id, m.state, ts_rank(m.words, to_tsquery('simple', CASE
		   WHEN $3::text IS NOT NULL AND NOT EXISTS (SELECT 1 FROM brain_passage p
		     WHERE p.item_id = m.id AND p.model = $3) THEN $1 ELSE $2 END)) AS rank
		 FROM brain_memory m
		 WHERE m.state IN ('active', 'dormant') AND (
		   ($2 <> '' AND m.words @@ to_tsquery('simple', $2)) OR
		   ($3::text IS NOT NULL AND m.words @@ to_tsquery('simple', $1) AND NOT EXISTS (
		     SELECT 1 FROM brain_passage p WHERE p.item_id = m.id AND p.model = $3)))
		 ORDER BY rank DESC, m.created_at DESC, m.id`,
		[tsq(all), tsq(cut), model]
	);
	const active = rows.filter((r) => r.state === 'active').slice(0, DEPTH.words);
	const dormant = rows.filter((r) => r.state === 'dormant').slice(0, DEPTH.dormant);
	return [...active, ...dormant].sort((a, b) => Number(b.rank) - Number(a.rank)).map((r) => r.id);
}

/** The words not held by more than a quarter of live memories (all of them below 100). */
async function uncommon(q: Q, words: string[]): Promise<string[]> {
	const [{ n }] = await q<{ n: number }>(
		`SELECT count(*)::int AS n FROM brain_memory WHERE state IN ('active', 'dormant')`
	);
	if (n < COMMON.from) return words;
	const held = await q<{ w: string; df: number }>(
		`SELECT w, (SELECT count(*)::int FROM brain_memory m WHERE m.state IN ('active', 'dormant')
		   AND m.words @@ to_tsquery('simple', w)) AS df
		 FROM unnest($1::text[]) AS w`,
		[words]
	);
	return held.filter((h) => h.df <= n * COMMON.share).map((h) => h.w);
}

/** The links and states around the seeds, two hops out. */
async function graph(q: Q, seeds: string[]) {
	const links: Link[] = [];
	const nodes = new Map<string, Node>();
	let ring = seeds;
	for (let hop = 0; hop < 2 && ring.length; hop++) {
		const ls = await q<{
			source_id: string;
			target_id: string;
			relation: string;
			strength: number;
		}>(
			`SELECT source_id, target_id, relation, strength FROM brain_link
			 WHERE source_id = ANY($1::uuid[]) OR target_id = ANY($1::uuid[])`,
			[ring]
		);
		const ns = await q<Node>(
			`SELECT id, state FROM brain_memory WHERE state IN ('active', 'dormant')
			 AND id = ANY($1::uuid[])`,
			[[...new Set([...ring, ...ls.flatMap((l) => [l.source_id, l.target_id])])]]
		);
		for (const n of ns) nodes.set(n.id, n);
		for (const l of ls)
			links.push({
				source: l.source_id,
				target: l.target_id,
				relation: l.relation,
				strength: Number(l.strength)
			});
		ring = ns.map((n) => n.id).filter((id) => !ring.includes(id));
	}
	return { links, nodes };
}

export type RecallRank = {
	id: string;
	activation: number;
	seed: boolean;
	words_rank: number | null;
	meaning_rank: number | null;
	similarity: number | null;
};

/** Ranks live memories for a query: words and meaning fused, then spread over links, cut to limit. */
export async function rankRecall(q: Q, query: string, limit: number): Promise<RecallRank[]> {
	await indexPending(q);
	const asked = await embedAll([query]);
	const vector = asked?.vectors[0] ?? null;
	const model = vector ? asked!.model : null;
	const words = await wordsList(q, query, model);
	const meaning = model && vector ? await meaningList(q, model, vector) : [];
	const fused = fuse([
		{ ids: words, weight: FUSION.words },
		{ ids: meaning.map((m) => m.id), weight: FUSION.meaning }
	]);
	if (!fused.size) return [];
	const { links, nodes } = await graph(q, [...fused.keys()]);
	const best = Math.max(...fused.values());
	const lit = spread(new Map([...fused].map(([id, s]) => [id, s / best])), links, nodes);
	const sim = new Map(meaning.map((m) => [m.id, m.best]));
	return order(fused, lit)
		.filter((r) => nodes.has(r.id))
		.slice(0, limit)
		.map((r) => ({
			...r,
			words_rank: words.includes(r.id) ? words.indexOf(r.id) + 1 : null,
			meaning_rank: sim.has(r.id) ? meaning.findIndex((m) => m.id === r.id) + 1 : null,
			similarity: sim.get(r.id) ?? null
		}));
}
