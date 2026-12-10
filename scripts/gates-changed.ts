// I-268: a PR's gates, measured and judged before the push. CI's plan needs its OIDC token, so the
// plan comes from live through the session's MCP: save `gate.preview { intent }`'s answer as JSON,
// then `bun run gates:changed <preview.json> [G-12,G-40]`. Each gate is measured in this workspace as
// CI's runner measures it (scripts/gate-measure.ts) and judged as the judge judges a PR
// (judgeChange: the looser of the baseline and main's value, never past the rule). Nothing is
// reported: a local value is evidence, not a verdict. Exits 1 when any gate is red.
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { judgeChange } from '../api/gates/rule';
import { measure, type Measurable } from './gate-measure';
import { inParallel } from './pool';

export type Previewed = Measurable & {
	gate_id: string;
	name: string;
	title: string;
	def_hash: string;
	rule: string;
	tolerance: number;
	baseline: number | null;
	main: number | null;
	source_hash: string;
};
type Held = Pick<Previewed, 'rule' | 'tolerance' | 'baseline' | 'main'>;

/** The judge's verdict for a PR's value (api/judge.ts judgeReport), from what the preview holds. */
export function judgeLocal(g: Held, value: number) {
	return judgeChange(g.rule, value, g.baseline, g.main, g.tolerance);
}

/** Whether the workspace file is the gate's locked source; CI writes the locked one over it. */
export function isLocked(ws: string, g: Pick<Previewed, 'spec' | 'source_hash'>) {
	const path = join(ws, g.spec.path);
	return existsSync(path) && bytesToHex(blake3(readFileSync(path))) === g.source_hash;
}

type Preview = { intent: string; gates: Previewed[] };
/** The preview itself, or execute's whole answer as the MCP saved it ({ results: [{ result }] }). */
export function previewOf(json: unknown): Preview {
	const wrapped = (json as { results?: { op?: string; result?: Preview }[] }).results;
	const found = wrapped ? wrapped.find((r) => r.op === 'gate.preview')?.result : (json as Preview);
	if (!found || !Array.isArray(found.gates)) throw new Error('not a gate.preview answer');
	return found;
}

async function main(file: string | undefined, only: string | undefined) {
	if (!file) {
		console.error(
			'usage: bun run gates:changed <preview.json> [G-1,G-2]  (gate.preview { intent })'
		);
		process.exit(2);
	}
	const preview = previewOf(JSON.parse(readFileSync(file, 'utf8')));
	const wanted = only ? new Set(only.split(',').map((n) => n.trim().toUpperCase())) : null;
	const gates = preview.gates.filter(
		(g) => (g.runner === 'test' || g.runner === 'metric') && (!wanted || wanted.has(g.name))
	);
	console.log(`Measuring ${gates.length} gates of ${preview.intent}'s PR in this workspace`);
	const ws = process.cwd();
	const results = await inParallel(gates, Math.max(2, availableParallelism()), async (g) => {
		const m = await measure(ws, g).catch(() => ({ value: Number.NaN, ms: 0, log: 'error' }));
		return { g, m, locked: isLocked(ws, g), verdict: judgeLocal(g, m.value) };
	});
	const red = results.filter((r) => !r.verdict.pass);
	for (const { g, m, locked, verdict } of results)
		console.log(
			`${verdict.pass ? 'PASS ' : 'FAIL '} ${g.name} ${g.title}: ${m.value} (${g.rule.split(' ')[0]} ${verdict.limit})${locked ? '' : ' [workspace copy differs from the locked source: propose it on the intent, or merge main]'}`
		);
	for (const { g, m } of red) console.log(`\n--- ${g.name} ${g.spec.path}\n${m.log.slice(-4_000)}`);
	console.log(
		`\n${results.length - red.length} passed, ${red.length} failed${red.length ? `: ${red.map((r) => r.g.name).join(', ')}` : ''}`
	);
	process.exit(red.length ? 1 : 0);
}

if (import.meta.main) await main(process.argv[2], process.argv[3]);
