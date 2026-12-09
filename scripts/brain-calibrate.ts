// I-98: recalibrates the meaning floor on the fixed recall set's recorded vectors (no network).
// For each floor it scores meaning alone (best passage cosine, the length penalty, top 5) and
// prints the hit rate, and how true hits and the best wrong answers are spread. The floor to keep
// is the highest one that loses no hit; set MEANING.floor in api/brain/rank.ts to it.
//   bun scripts/brain-calibrate.ts
import { passages } from '../api/brain/passages';
import { inParallel } from './pool';
import { meaningOrder, MEANING } from '../api/brain/rank';
import { loadRecording, loadSet, replay } from '../test/brain/recall-set';

const set = loadSet();
const rec = loadRecording();
if (!rec) throw new Error('no recording: run scripts/brain-record.ts first');
const e = replay(rec);
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

const items = await inParallel(set.memories, 8, async (m) => ({
	key: m.key,
	vectors: await e.embed(passages(m.text, m.impact ?? '').map((p) => p.text))
}));
const queries = await inParallel(set.queries, 8, async (q) => ({
	...q,
	v: (await e.embed([q.q]))[0]
}));
const scored = queries.map((q) => ({
	hits: q.hits,
	all: items.map((it) => ({
		id: it.key,
		best: Math.max(...it.vectors.map((v) => dot(q.v, v))),
		vectors: it.vectors.length
	}))
}));

const pct = (xs: number[], p: number) => xs.sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)];
const truth = scored.map((s) =>
	Math.max(...s.all.filter((a) => s.hits.includes(a.id)).map((a) => a.best))
);
const wrong = scored.map((s) =>
	Math.max(...s.all.filter((a) => !s.hits.includes(a.id)).map((a) => a.best))
);
console.log(`model ${rec.model}, ${rec.dims} dims; floor now ${MEANING.floor}`);
console.log(
	`true hit cosine: min ${pct(truth, 0).toFixed(3)} p10 ${pct(truth, 0.1).toFixed(3)} median ${pct(truth, 0.5).toFixed(3)}`
);
console.log(
	`best wrong cosine: median ${pct(wrong, 0.5).toFixed(3)} p90 ${pct(wrong, 0.9).toFixed(3)} max ${pct(wrong, 1).toFixed(3)}`
);
let keep = 0;
let best = -1;
for (let f = 0.1; f <= 0.8001; f += 0.025) {
	const rate =
		scored.filter((s) =>
			meaningOrder(s.all, { floor: f, top: set.top }).some((r) => s.hits.includes(r.id))
		).length / scored.length;
	console.log(`floor ${f.toFixed(3)}  meaning-only hit rate ${rate.toFixed(3)}`);
	if (rate >= best) [best, keep] = [rate, f];
}
console.log(`keep: floor ${keep.toFixed(3)} (highest floor at the best rate ${best.toFixed(3)})`);
