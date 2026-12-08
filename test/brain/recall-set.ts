// I-98: the fixed recall set, its recorded vectors, and how it is scored. Used by the hit-rate
// gate (gates/brain/recall-hit-rate.ts), the recorder (scripts/brain-record.ts) and the
// calibration (scripts/brain-calibrate.ts). No network: vectors are replayed from the recording.
import { readFileSync, existsSync } from 'node:fs';
import type { Embedder } from '../../api/brain/embed';
import { passages, textHash } from '../../api/brain/passages';

export type RecallSet = {
	top: number;
	memories: { key: string; text: string; impact?: string }[];
	queries: { q: string; hits: string[] }[];
};
/** Vectors as int8 (value * 127, after normalising), base64, by the hash of their text. */
export type Recording = { model: string; dims: number; vectors: Record<string, string> };

const dir = new URL('./', import.meta.url);
export const SET_FILE = new URL('recall-set.json', dir);
export const RECORDING_FILE = new URL('recall-vectors.json', dir);

export const loadSet = (): RecallSet => JSON.parse(readFileSync(SET_FILE, 'utf8'));
export const loadRecording = (): Recording | null =>
	existsSync(RECORDING_FILE) ? JSON.parse(readFileSync(RECORDING_FILE, 'utf8')) : null;

/** Every text the brain will ask to embed for this set: each memory's passages and each query. */
export const textsOf = (set: RecallSet) => [
	...new Set([
		...set.memories.flatMap((m) => passages(m.text, m.impact ?? '').map((p) => p.text)),
		...set.queries.map((q) => q.q)
	])
];

export const encode = (v: number[]) => {
	const n = Math.hypot(...v);
	return Buffer.from(Int8Array.from(v, (x) => Math.round((x / n) * 127)).buffer).toString('base64');
};
const decode = (s: string) => [...new Int8Array(Buffer.from(s, 'base64'))].map((x) => x / 127);

/** An embedder that answers from the recording; a text it has no vector for is an error. */
export function replay(r: Recording): Embedder {
	return {
		model: r.model,
		embed: async (texts) =>
			texts.map((t) => {
				const v = r.vectors[textHash(t)];
				if (!v) throw new Error(`no recorded vector for: ${t.slice(0, 60)}`);
				return decode(v);
			})
	};
}

type Run = (op: string, input: object) => Promise<unknown>;

/**
 * Captures every memory of the set (impact as the agent's own), lets `ready` index them, then
 * asks every query once and counts a hit when any expected memory is in the top. Returns the share of queries hit.
 */
export async function score(
	run: Run,
	ready: () => Promise<void> = async () => {},
	set: RecallSet = loadSet()
) {
	const ids = new Map<string, string>();
	for (const m of set.memories) {
		const c = (await run('brain.capture', { text: m.text, impact: m.impact })) as {
			memory: string;
		};
		ids.set(m.key, c.memory);
	}
	await ready();
	const misses: string[] = [];
	for (const [k, q] of set.queries.entries()) {
		const r = (await run('brain.recall', { query: q.q, limit: set.top, session: `set-${k}` })) as {
			items: { id: string }[];
		};
		const got = new Set(r.items.map((i) => i.id));
		if (!q.hits.some((h) => got.has(ids.get(h)!))) misses.push(q.q);
	}
	return { rate: (set.queries.length - misses.length) / set.queries.length, misses };
}
