// I-98 Brain 2: how recall ranks. Pure functions, no database: the lists come in, an order goes
// out. After the mnemos-mcp architecture (spec brain-engine.md section 5), as our own code.

/** Reciprocal rank fusion: score(id) = sum of weight / (k + rank), rank from 1. */
export const FUSION = { k: 60, words: 0.3, meaning: 0.5 } as const;

/**
 * Meaning: a floor on the best passage's cosine, and a small penalty for many passages. The floor
 * is the highest that loses no hit on the recall set (scripts/brain-calibrate.ts, Qwen3 Embedding
 * 8B at 1024 dimensions, 2026-12-08); mnemos' 0.35 was calibrated on MiniLM.
 */
export const MEANING = { floor: 0.325, lambda: 0.02, top: 30 } as const;

/** Spreading activation over links: two hops, halving each hop. */
export const SPREAD = { hops: 2, decay: 0.5, fire: 0.1, land: 0.05, fanout: 5 } as const;

/** How much a link of each relation carries. Unlisted relations carry 0.5. */
export const RELATION_WEIGHT: Record<string, number> = {
	supports: 1,
	elaborates: 1,
	causes: 0.9,
	distilled_into: 0.9,
	part_of: 0.9,
	instance_of: 0.9,
	analogous_to: 0.8,
	co_activated: 0.6,
	contradicts: 0.5,
	temporal_before: 0.4,
	temporal_after: 0.4,
	interferes_with: 0.3
};
export const relationWeight = (relation: string) => RELATION_WEIGHT[relation] ?? 0.5;

export type Ranked = { ids: string[]; weight: number };

/** Fuses ranked lists; each id is scored once per list, at its first (best) position. */
export function fuse(lists: Ranked[], k: number = FUSION.k): Map<string, number> {
	const score = new Map<string, number>();
	for (const { ids, weight } of lists) {
		const seen = new Set<string>();
		ids.forEach((id, i) => {
			if (seen.has(id)) return;
			seen.add(id);
			score.set(id, (score.get(id) ?? 0) + weight / (k + i + 1));
		});
	}
	return score;
}

export type Scored = { id: string; best: number; vectors: number };

/**
 * Orders items by meaning: the best passage's cosine minus lambda * ln(vectors scored). The
 * penalty only reorders; the floor is held against the best cosine itself.
 */
export function meaningOrder(
	items: Scored[],
	o: { floor?: number; lambda?: number; top?: number } = {}
): Scored[] {
	const { floor, lambda, top } = { ...MEANING, ...o };
	const key = (s: Scored) => s.best - lambda * Math.log(Math.max(1, s.vectors));
	return items
		.filter((s) => s.best >= floor)
		.sort((a, b) => key(b) - key(a) || a.id.localeCompare(b.id))
		.slice(0, top);
}

export type Link = { source: string; target: string; relation: string; strength: number };
export type Node = { id: string; state: 'active' | 'dormant' };

/**
 * Spreads activation from the seeds over links, both directions. A sender fires at >= 0.1; it
 * sends to its strongest five neighbours, shares normalised to 1; what arrives is summed over
 * senders, then held to the landing floor and capped at 1. Dormant memories receive but do not
 * relay; a memory already reached is not reached again. Returns only the newly lit ones.
 */
export function spread(
	seeds: Map<string, number>,
	links: Link[],
	nodes: Map<string, Node>,
	o: { [K in keyof typeof SPREAD]?: number } = {}
): Map<string, number> {
	const { hops, decay, fire, land, fanout } = { ...SPREAD, ...o };
	const reached = new Set(seeds.keys());
	const lit = new Map<string, number>();
	let frontier = new Map(
		[...seeds].filter(([id, a]) => nodes.get(id)?.state === 'active' && a >= fire)
	);
	for (let hop = 1; hop <= hops && frontier.size; hop++) {
		const arriving = new Map<string, number>();
		for (const [sender, act] of frontier) {
			const shares = neighbours(sender, links, nodes, reached, fanout);
			for (const [n, share] of shares)
				arriving.set(n, (arriving.get(n) ?? 0) + act * decay ** hop * share);
		}
		const next = new Map<string, number>();
		for (const [n, a] of arriving) {
			if (a < land) continue;
			const act = Math.min(1, a);
			reached.add(n);
			lit.set(n, act);
			if (nodes.get(n)?.state === 'active' && act >= fire) next.set(n, act);
		}
		frontier = next;
	}
	return lit;
}

/** A sender's strongest neighbours (by link strength times relation weight), shares summing to 1. */
function neighbours(
	sender: string,
	links: Link[],
	nodes: Map<string, Node>,
	reached: Set<string>,
	fanout: number
): Map<string, number> {
	const best = new Map<string, number>();
	for (const l of links) {
		const other = l.source === sender ? l.target : l.target === sender ? l.source : null;
		if (!other || reached.has(other) || !nodes.has(other)) continue;
		const w = l.strength * relationWeight(l.relation);
		if (w > (best.get(other) ?? 0)) best.set(other, w);
	}
	const kept = [...best].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, fanout);
	const total = kept.reduce((s, [, w]) => s + w, 0);
	return new Map(total > 0 ? kept.map(([id, w]) => [id, w / total]) : []);
}

/**
 * One order out of the fused seeds and the lit: activation = score / best score for seeds; a lit
 * memory never outranks the best seed. Activation below fire is dropped; ties go to the fused score.
 */
export function order(
	fused: Map<string, number>,
	lit: Map<string, number>,
	fire: number = SPREAD.fire
): { id: string; activation: number; seed: boolean }[] {
	const max = Math.max(0, ...fused.values());
	const out = [...fused].map(([id, s]) => ({
		id,
		activation: max > 0 ? s / max : 0,
		seed: true,
		fused: s
	}));
	for (const [id, a] of lit) out.push({ id, activation: Math.min(a, 1), seed: false, fused: 0 });
	return out
		.filter((r) => r.activation >= fire)
		.sort((a, b) => b.activation - a.activation || b.fused - a.fused || a.id.localeCompare(b.id))
		.map(({ id, activation, seed }) => ({ id, activation, seed }));
}
