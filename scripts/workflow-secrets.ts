// I-381: live's secrets reach only live, and only the steps that use them. A repository secret is
// readable by any workflow file on any pushed branch; the branch expression in front of it is not
// a boundary. So the workflows themselves keep four rules, and this finds every break of them:
//   1. no workflow-level env reads a secret (it would reach every step of every job);
//   2. every action from another repository is pinned by its commit SHA (a tag can move);
//   3. no tool is run at @latest (bunx neon@latest ran whatever was published that minute);
//   4. a live-only secret is read on a step (its env or with), in a job that runs in an
//      environment, as `secrets.X` in the live environment or behind `github.ref_name == 'live'`
//      in the branch's own environment; never at job level, where every step sees it.
// The live-only secrets are the GitHub environment live's to hold (Samuel moves the values, I-381).
//   bun scripts/workflow-secrets.ts   prints each break and exits 1 if there is one
import { readdirSync, readFileSync } from 'node:fs';

/** Secrets only live's deploy may read: held by the GitHub environment `live`. */
export const LIVE_ONLY = [
	'BETTER_AUTH_SECRET',
	'REDPILL_API_KEY',
	'ZERNIO_API_KEY',
	'ZERNIO_WEBHOOK_SECRET',
	'MAIA_GITHUB_WEBHOOK_SECRET',
	'MAIA_CLOUD_WORKER_FIRE_TOKEN',
	'MAIA_CLOUD_WORKER_FIRE_TOKEN_2',
	'MAIA_CLOUD_WORKER_FIRE_TOKEN_3',
	'SUPADATA_API_KEY'
] as const;

// The GitHub App's key (MAIA_BOT_APP_ID, MAIA_BOT_PRIVATE_KEY) is live's too, but promote.yml and
// gate-runner.yml still mint tokens with it outside any environment; it stays a repository secret
// until I-321 and I-352 retire those paths, and joins LIVE_ONLY then.

/** Our own repository: its reusable workflows are pinned by the branch the rules protect. */
const OWN = 'MaiaCityCoop/maia.city/';

type Step = { uses?: string; env?: unknown; with?: unknown } & Record<string, unknown>;
type Job = { environment?: unknown; env?: unknown; steps?: Step[]; uses?: string };
export type Flow = { env?: unknown; jobs?: Record<string, Job>; runs?: { steps?: Step[] } };

/** Every string under node. */
function strings(node: unknown): string[] {
	if (typeof node === 'string') return [node];
	if (!node || typeof node !== 'object') return [];
	return Object.values(node).flatMap(strings);
}

const environmentName = (job: Job) => {
	const e = job.environment;
	return typeof e === 'string' ? e : (e as { name?: string } | undefined)?.name;
};

/** Rule 2: what is wrong with one `uses:`; undefined when it is pinned. */
export function unpinned(uses: string): string | undefined {
	if (uses.startsWith('./') || uses.startsWith(OWN)) return undefined;
	return /@[0-9a-f]{40}$/.test(uses) ? undefined : `uses ${uses} is not pinned by commit SHA`;
}

/** Rule 4: how a step may read a live-only secret, given its job's environment. */
function liveRead(value: string, key: string, env: string | undefined): boolean {
	if (env === 'live') return value === `\${{ secrets.${key} }}`;
	if (env === '${{ github.ref_name }}')
		return value === `\${{ github.ref_name == 'live' && secrets.${key} || '' }}`;
	return false;
}

/** Every break of the four rules in one workflow or action file; empty when there is none. */
export function breaks(file: string, flow: Flow, text: string): string[] {
	const wrong: string[] = [];
	if (strings(flow.env).some((s) => /secrets\./.test(s)))
		wrong.push(`${file}: workflow-level env reads a secret`);
	if (/@latest\b/.test(text)) wrong.push(`${file}: runs a tool @latest`);
	const jobs = Object.entries(flow.jobs ?? {});
	const steps = [
		...(flow.runs?.steps ?? []).map((s) => ({ job: 'action', s })),
		...jobs.flatMap(([job, j]) => (j.steps ?? []).map((s) => ({ job, s })))
	];
	for (const [job, j] of jobs) {
		const why = j.uses && unpinned(j.uses);
		if (why) wrong.push(`${file}: job ${job} ${why}`);
	}
	for (const { job, s } of steps) {
		const why = s.uses && unpinned(s.uses);
		if (why) wrong.push(`${file}: job ${job} ${why}`);
	}
	for (const key of LIVE_ONLY) {
		const read = (v: string) => new RegExp(`secrets\\.${key}\\b`).test(v);
		for (const [job, j] of jobs) {
			if (strings(j.env).some(read)) wrong.push(`${file}: job ${job} reads ${key} at job level`);
			const env = environmentName(j);
			for (const s of j.steps ?? [])
				for (const v of strings([s.env, s.with]).filter(read))
					if (!liveRead(v, key, env))
						wrong.push(`${file}: job ${job} reads ${key} outside live's environment: ${v}`);
			const elsewhere = strings({ ...j, env: undefined, steps: undefined }).some(read);
			const inRun = (j.steps ?? []).some((s) => strings({ ...s, env: 0, with: 0 }).some(read));
			if (elsewhere || inRun) wrong.push(`${file}: job ${job} reads ${key} outside a step's env`);
		}
	}
	return wrong;
}

/** Every workflow and local action, parsed, with its text. */
export function files(root = '.github') {
	const flows = readdirSync(`${root}/workflows`)
		.filter((f) => /\.ya?ml$/.test(f))
		.map((f) => `${root}/workflows/${f}`);
	const actions = readdirSync(`${root}/actions`).map((a) => `${root}/actions/${a}/action.yml`);
	return [...flows, ...actions].map((file) => {
		const text = readFileSync(file, 'utf8');
		return { file, text, flow: Bun.YAML.parse(text) as Flow };
	});
}

if (import.meta.main) {
	const wrong = files().flatMap(({ file, flow, text }) => breaks(file, flow, text));
	for (const w of wrong) console.error(w);
	process.exit(wrong.length ? 1 : 0);
}
