// The gate runner (I-7): asks live which gates to run for this CI run, writes each gate's
// hash-locked source over the workspace copy, runs it with a clean environment and a 60 s
// limit, and reports one number per gate. Live's judge decides; this job only fails if it
// says so. Run from main's checkout: bun runner/scripts/gate-runner.ts <workspace>
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { judgeValue } from '../api/gates/rule';
import { findGuilty, type Guilty } from './bisect';
import { retry } from './retry';
import { smoke } from './smoke';
import { trainRange } from './train';
import { OpCallError, tolerant } from './state-sync';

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
	if (!res.ok) throw new OpCallError(op, res.status, body.error ?? '');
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

/** Waits until the environment's /health reports this commit: a finished deploy is not yet serving it. */
async function waitServed(branch: 'next' | 'live') {
	await retry(
		async () => {
			const served = await fetch(`${ENV_API[branch]}/health`)
				.then((r) => r.json() as Promise<{ commit?: string }>)
				.then((h) => h.commit)
				.catch(() => undefined);
			if (served !== SHA)
				throw new Error(
					`${branch} never served ${SHA.slice(0, 7)} (serves ${served ?? 'unknown'})`
				);
		},
		{ attempts: Number.POSITIVE_INFINITY, baseMs: 5_000, maxMs: 30_000, deadlineMs: 15 * 60_000 }
	);
}

/**
 * On next and live: once the environment serves this commit, advance the intents whose
 * merge commits the push carries. Waiting first also means live already serves any state
 * op this push brings.
 */
/** Advances what the push carries; returns the carried merge commits (I-56: next proposes them). */
async function advanceBranch(branch: 'next' | 'live'): Promise<string[]> {
	await waitServed(branch);
	const c = await tolerant('state.candidates', () =>
		call<{ candidates: { intent: string; merge_sha: string }[] }>(token, 'state.candidates', {})
	);
	if (!c) return [];
	const contained = c.candidates.filter(
		(x) =>
			Bun.spawnSync(['git', 'merge-base', '--is-ancestor', x.merge_sha, 'HEAD'], { cwd: WS })
				.exitCode === 0
	);
	console.log(
		`${branch} serves ${SHA.slice(0, 7)}, carrying: ${contained.map((x) => x.intent).join(', ') || 'no new intents'}`
	);
	if (!contained.length) return [];
	const shas = contained.map((x) => x.merge_sha);
	const r = await tolerant('state.advance', () =>
		call<{ moved: string[] }>(token, 'state.advance', { shas })
	);
	if (r) console.log(`moved ${r.moved.join(', ') || 'nothing'}`);
	return shas;
}

/** Each gate's hash-locked source, fetched once. */
const sources = new Map<string, Uint8Array>();

/** Writes the gate's locked source over the workspace copy; the commit's own copy is never used. */
async function placeSource(g: Gate) {
	let bytes = sources.get(g.source_hash);
	if (!bytes) {
		const src = await call<{ base64: string }>(token, 'gate.source', { hash: g.source_hash });
		bytes = new Uint8Array(Buffer.from(src.base64, 'base64'));
		if (bytesToHex(blake3(bytes)) !== g.source_hash) throw new Error('source_mismatch');
		sources.set(g.source_hash, bytes);
	}
	const path = normalize(join(WS, g.spec.path));
	if (!path.startsWith(normalize(WS))) throw new Error('bad_path');
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, bytes);
}

/** I-56: every gate green on next; the carried intents move to proposal for a person to sign. */
async function propose(carried: string[]) {
	if (!carried.length) return;
	const r = await tolerant('state.propose', () =>
		call<{ moved: string[] }>(token, 'state.propose', { shas: carried })
	);
	if (r) console.log(`proposed ${r.moved.join(', ') || 'nothing'}`);
}

/** Tells live where the queued PR stands; an older live without the op only warns. */
async function queue(status: 'queued' | 'dropped', gates: string[]) {
	await tolerant('state.queue', () => call(token, 'state.queue', { status, gates }));
}

/** Asks live for the plan, measures every gate and reports it; prints one line per gate. */
async function measureGates() {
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
			await placeSource(g);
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
	return results;
}

const pushed = /^refs\/heads\/(next|live)$/.exec(REF)?.[1] as 'next' | 'live' | undefined;
if (pushed === 'next') {
	// I-24: next must pass its smoke check before its train moves on.
	await waitServed('next');
	const failed = await smoke(ENV_API.next, SHA, { attempts: 4, log: console.log });
	if (!failed.length) {
		console.log(`next passes its smoke check at ${SHA.slice(0, 7)}`);
		const carried = await advanceBranch('next');
		// I-56: next measures every gate; all green, the carried intents wait for a signature.
		const measured = await measureGates();
		if (!measured.every((r) => r.verdict?.pass)) {
			console.log(`::error::gates red on next at ${SHA.slice(0, 7)}: nothing is proposed`);
			process.exit(1);
		}
		await propose(carried);
		process.exit(0);
	}
	console.log(`::error::next is red at ${SHA.slice(0, 7)}: ${failed.join(', ')}`);
	// Only a blamed intent is held back; without one the whole train waits.
	if (await blameTrain(failed)) await advanceBranch('next');
	process.exit(1);
}
if (pushed) {
	await advanceBranch(pushed);
	process.exit(0);
}

// I-59: in GitHub's merge queue the board shows the PR as queued while it is tested on top of main.
const QUEUED = process.env.GITHUB_EVENT_NAME === 'merge_group';
if (QUEUED) await queue('queued', []);
const results = await measureGates();
if (QUEUED) {
	const red = results.filter((r) => !r.verdict?.pass).map((r) => r.gate.name);
	if (red.length) await queue('dropped', red);
}
// On main: the squash title names the PR that landed; its intent becomes merged (I-9).
if (REF === 'refs/heads/main') {
	const subject = Bun.spawnSync(['git', 'log', '-1', '--format=%s'], { cwd: WS })
		.stdout.toString()
		.trim();
	const pr = /\(#(\d+)\)\s*$/.exec(subject)?.[1];
	if (pr) {
		const r = await tolerant('state.merged', () =>
			call<{ moved: string[] }>(token, 'state.merged', { pr: Number(pr) })
		);
		if (r)
			console.log(`PR #${pr} landed: ${r.moved.join(', ') || 'no intent in working'} -> merged`);
	} else console.log(`No PR number in "${subject}"; no intent moved.`);
	const red = results.filter((r) => r.verdict && !r.verdict.pass);
	if (red.length) await blame(red.map((r) => ({ gate: r.gate, limit: r.verdict!.limit })));
}

/** Hands the blamed commit to the revert job (I-22), on main and on next. */
function writeGuilty(guilty: Guilty, intent: string | undefined, names: string[]) {
	const out = process.env.GITHUB_OUTPUT;
	if (!out) return;
	appendFileSync(
		out,
		[
			`guilty_sha=${guilty.sha}`,
			`guilty_subject=${guilty.subject.replace(/[\r\n]/g, ' ')}`,
			`guilty_pr=${guilty.pr}`,
			`guilty_intent=${intent ?? ''}`,
			`guilty_gates=${names.join(',')}`,
			''
		].join('\n')
	);
}

/** Starts this workspace's API on PGlite, as `sha`, and runs the failed smoke checks on it. */
async function smokeLocally(sha: string, failed: string[]) {
	const port = 8790;
	const p = Bun.spawn(['bun', 'api/dev.ts'], {
		cwd: WS,
		stdout: 'ignore',
		stderr: 'ignore',
		env: {
			PATH: process.env.PATH ?? '',
			HOME: process.env.HOME ?? '/tmp',
			PORT: String(port),
			MAIA_DB_DIR: 'memory://',
			MAIA_FILES_DIR: `/tmp/maia-train-${sha.slice(0, 7)}`,
			MAIA_COMMIT: sha,
			AUTH_URL: 'http://localhost:9'
		}
	});
	try {
		const url = `http://localhost:${port}`;
		await retry(
			async () => {
				const r = await fetch(`${url}/health`);
				if (!r.ok) throw new Error(`health ${r.status}`);
			},
			{ attempts: Number.POSITIVE_INFINITY, baseMs: 250, maxMs: 2_000, deadlineMs: 60_000 }
		).catch(() => {});
		return (await smoke(url, sha)).filter((f) => failed.includes(f));
	} finally {
		p.kill();
		await p.exited;
	}
}

/**
 * I-24: next is red after a promotion. Bisect the train (main's commits the merge carried)
 * by running each candidate's API locally; the guilty intent goes back to working and the
 * revert job reverts it on main. Returns whether someone was blamed.
 */
async function blameTrain(failed: string[]): Promise<boolean> {
	const range = trainRange(WS, 'HEAD');
	if (!range) {
		console.log('::warning::next is red, but this push is no promotion merge: nobody blamed');
		return false;
	}
	const probe = async (sha: string) => {
		Bun.spawnSync(['git', 'checkout', '-qf', sha], { cwd: WS });
		run(['bun', 'install', '--frozen-lockfile']);
		return (await smokeLocally(sha, failed)).length === 0;
	};
	const guilty = await findGuilty({ dir: WS, good: range.good, bad: range.bad, check: probe });
	Bun.spawnSync(['git', 'checkout', '-qf', SHA], { cwd: WS });
	if (!guilty || guilty.pr == null) {
		console.log(
			`::warning::next is red (${failed.join(', ')}) but no train commit fails locally: the whole train waits`
		);
		return false;
	}
	console.log(`Red train on next: blamed ${guilty.sha.slice(0, 7)} "${guilty.subject}"`);
	const r = await tolerant('state.red_train', () =>
		call<{ moved: string[] }>(token, 'state.red_train', {
			pr: guilty.pr,
			sha: guilty.sha,
			checks: failed
		})
	);
	if (r)
		console.log(`PR #${guilty.pr}: ${r.moved.join(', ') || 'no intent in the train'} -> working`);
	writeGuilty(guilty, r?.moved[0], failed);
	return true;
}

/**
 * I-10: main is red. Bisect main's commits since the last green one, re-running only the
 * failing gates (not reported: probes are evidence, not verdicts), and hand the guilty
 * intent back to working.
 */
async function blame(red: { gate: Gate; limit: number }[]) {
	const last = await tolerant('state.last_green', () =>
		call<{ sha: string | null }>(token, 'state.last_green', {})
	);
	if (!last) return;
	const good = last.sha;
	// Held to the same limit the judge used (the rule tightened by the baseline).
	const passes = (g: Gate, limit: number, value: number) =>
		judgeValue(`${g.rule.split(' ')[0]} ${limit}`, value, null).pass;
	const probe = async (sha: string) => {
		Bun.spawnSync(['git', 'checkout', '-qf', sha], { cwd: WS });
		if (existsSync(join(WS, 'package.json'))) run(['bun', 'install', '--frozen-lockfile']);
		for (const { gate, limit } of red) {
			await placeSource(gate);
			if (!passes(gate, limit, measure(gate).value)) return false;
		}
		return true;
	};
	const guilty = await findGuilty({ dir: WS, good, bad: SHA, check: probe });
	Bun.spawnSync(['git', 'checkout', '-qf', SHA], { cwd: WS });
	const names = red.map((r) => r.gate.name);
	if (!guilty) {
		console.log(
			`::warning::${names.join(', ')} red on main but green on a re-run: flaky, nobody blamed`
		);
		return;
	}
	console.log(`Red on main: blamed ${guilty.sha.slice(0, 7)} "${guilty.subject}"`);
	if (guilty.pr == null) return;
	const r = await tolerant('state.red', () =>
		call<{ moved: string[] }>(token, 'state.red', { pr: guilty.pr, sha: guilty.sha, gates: names })
	);
	if (r) console.log(`PR #${guilty.pr}: ${r.moved.join(', ') || 'no delivered intent'} -> working`);
	// I-22: the revert job (a later job, with the App token) opens the revert PR.
	writeGuilty(guilty, r?.moved[0], names);
}

process.exit(results.every((r) => r.verdict?.pass) ? 0 : 1);
