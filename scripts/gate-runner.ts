// The gate runner (I-7): asks live which gates to run for this CI run, writes each gate's
// hash-locked source over the workspace copy, runs it with a clean environment and a 60 s
// limit, and reports one number per gate. Live's judge decides; this job only fails if it
// says so. Run from main's checkout: bun runner/scripts/gate-runner.ts <workspace>
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const LIVE =
	process.env.MAIA_GATE_API ??
	'https://br-silent-hall-bh3dqkli-api.compute.c-10.eu-central-1.aws.neon.tech';
const WS = process.argv[2] ?? '.';
const TIMEOUT_MS = 60_000;
const MAX_LOG = 1024 * 1024;

type Gate = {
	gate_id: string;
	name: string;
	title: string;
	def_hash: string;
	runner: 'test' | 'metric';
	spec: { path: string; name?: string };
	rule: string;
	source_hash: string;
};
type Verdict = { gate: string; value: number; limit: number; pass: boolean; tightened: boolean };

/** A GitHub Actions OIDC token for live (audience maia.city). */
async function oidcToken(): Promise<string> {
	const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
	const bearer = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
	if (!url || !bearer) throw new Error('No OIDC token: the job needs permissions id-token: write');
	const res = await fetch(`${url}&audience=maia.city`, {
		headers: { authorization: `Bearer ${bearer}` }
	});
	if (!res.ok) throw new Error(`OIDC token request failed: ${res.status}`);
	return ((await res.json()) as { value: string }).value;
}

async function call<T>(token: string, op: string, input: object): Promise<T> {
	const res = await fetch(`${LIVE}/ci/${op}`, {
		method: 'POST',
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
		body: JSON.stringify(input)
	});
	const body = (await res.json().catch(() => ({}))) as T & { error?: string };
	if (!res.ok) throw new Error(`${op}: ${res.status} ${body.error ?? ''}`);
	return body;
}

/** Runs a command in the workspace with nothing from CI in its environment. */
function run(cmd: string[]) {
	const started = performance.now();
	const p = Bun.spawnSync(cmd, {
		cwd: WS,
		timeout: TIMEOUT_MS,
		env: {
			PATH: process.env.PATH ?? '',
			HOME: process.env.HOME ?? '/tmp',
			TZ: 'UTC',
			MAIA_SEED: '1',
			CI: 'true'
		}
	});
	const log = `${p.stdout.toString()}\n${p.stderr.toString()}`.slice(-MAX_LOG);
	return {
		code: p.exitCode,
		signal: p.signalCode,
		out: p.stdout.toString(),
		log,
		ms: Math.round(performance.now() - started)
	};
}

function measure(g: Gate) {
	if (g.runner === 'test') {
		const r = run(['bun', 'test', g.spec.path, ...(g.spec.name ? ['-t', g.spec.name] : [])]);
		return { value: r.code === 0 ? 1 : 0, ms: r.ms, log: r.log };
	}
	const r = run(['bun', g.spec.path]);
	const last = r.out.trim().split('\n').at(-1)?.trim() ?? '';
	const value = r.code === 0 && /^-?\d+(\.\d+)?$/.test(last) ? Number(last) : Number.NaN;
	return { value, ms: r.ms, log: r.log };
}

const token = await oidcToken();
const REF = process.env.GITHUB_REF ?? '';
const SHA = process.env.GITHUB_SHA ?? '';
/** Where each environment's API answers /health with the commit it serves (I-9). */
const ENV_API: Record<string, string> = {
	next:
		process.env.MAIA_NEXT_API ??
		'https://br-wild-fog-bhxug8xx-api.compute.c-10.eu-central-1.aws.neon.tech',
	live: LIVE
};

/** On next and live: advance the intents whose merge commits this push carries, once served. */
async function advanceBranch(branch: 'next' | 'live') {
	const { candidates } = await call<{ candidates: { intent: string; merge_sha: string }[] }>(
		token,
		'state.candidates',
		{}
	);
	const contained = candidates.filter(
		(c) =>
			Bun.spawnSync(['git', 'merge-base', '--is-ancestor', c.merge_sha, 'HEAD'], { cwd: WS })
				.exitCode === 0
	);
	console.log(
		`${branch} @ ${SHA.slice(0, 7)} carries: ${contained.map((c) => c.intent).join(', ') || 'no new intents'}`
	);
	if (!contained.length) return;
	// A finished deploy is not yet serving code: wait until /health reports this commit.
	const deadline = Date.now() + 15 * 60_000;
	for (;;) {
		const served = await fetch(`${ENV_API[branch]}/health`)
			.then((r) => r.json() as Promise<{ commit?: string }>)
			.then((h) => h.commit)
			.catch(() => undefined);
		if (served === SHA) break;
		if (Date.now() > deadline)
			throw new Error(`${branch} never served ${SHA.slice(0, 7)} (serves ${served ?? 'unknown'})`);
		await Bun.sleep(20_000);
	}
	const { moved } = await call<{ moved: string[] }>(token, 'state.advance', {
		shas: contained.map((c) => c.merge_sha)
	});
	console.log(`${branch} serves ${SHA.slice(0, 7)}: moved ${moved.join(', ') || 'nothing'}`);
}

const pushed = /^refs\/heads\/(next|live)$/.exec(REF)?.[1] as 'next' | 'live' | undefined;
if (pushed) {
	await advanceBranch(pushed);
	process.exit(0);
}

const plan = await call<{ commit: string; ref: string; intent: string | null; gates: Gate[] }>(
	token,
	'gate.plan',
	{}
);
console.log(
	`Gates for ${plan.ref} @ ${plan.commit.slice(0, 7)}${plan.intent ? ` (${plan.intent})` : ''}: ${plan.gates.length}`
);

const results: { gate: Gate; verdict?: Verdict; error?: string }[] = [];
for (const g of plan.gates) {
	try {
		const src = await call<{ base64: string }>(token, 'gate.source', { hash: g.source_hash });
		const bytes = new Uint8Array(Buffer.from(src.base64, 'base64'));
		if (bytesToHex(blake3(bytes)) !== g.source_hash) throw new Error('source_mismatch');
		const path = normalize(join(WS, g.spec.path));
		if (!path.startsWith(normalize(WS))) throw new Error('bad_path');
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, bytes); // the PR's own copy of a gate file is never used
		const m = measure(g);
		// A failed run reports 0 so the judge records it; NaN means no number was printed.
		const value = Number.isFinite(m.value) ? m.value : 0;
		const verdict = await call<Verdict>(token, 'gate.report', {
			gate_id: g.gate_id,
			def_hash: g.def_hash,
			value,
			ms: m.ms,
			log: Number.isFinite(m.value) ? m.log : `no number printed\n${m.log}`
		});
		results.push({ gate: g, verdict });
	} catch (e) {
		results.push({ gate: g, error: e instanceof Error ? e.message : String(e) });
	}
}

for (const { gate, verdict, error } of results)
	console.log(
		error
			? `ERROR ${gate.name} ${gate.title}: ${error}`
			: `${verdict!.pass ? 'PASS ' : 'FAIL '} ${gate.name} ${gate.title}: ${verdict!.value} (${gate.rule.split(' ')[0]} ${verdict!.limit})${verdict!.tightened ? ' baseline tightened' : ''}`
	);
// On main: the squash title names the PR that landed; its intent becomes merged (I-9).
if (REF === 'refs/heads/main') {
	const subject = Bun.spawnSync(['git', 'log', '-1', '--format=%s'], { cwd: WS })
		.stdout.toString()
		.trim();
	const pr = /\(#(\d+)\)\s*$/.exec(subject)?.[1];
	if (pr) {
		const { moved } = await call<{ moved: string[] }>(token, 'state.merged', { pr: Number(pr) });
		console.log(`PR #${pr} landed: ${moved.join(', ') || 'no intent in working'} -> merged`);
	} else console.log(`No PR number in "${subject}"; no intent moved.`);
}

process.exit(results.every((r) => r.verdict?.pass) ? 0 : 1);
