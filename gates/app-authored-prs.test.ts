// G (I-124) Agents' pull requests are authored by avenMAIA, the GitHub App, never by a person.
// Samuel was mailed for every merge because agents opened PRs under his account. Now:
//   - an agent asks live with intent.pr (I-299), and live opens (or updates) the PR as the App
//     through its outbox (api/forge-pr.ts); no workflow runner is taken for it;
//   - the only code that opens a PR is that and scripts/gh.ts's openPr (promotions and reverts),
//     and every workflow step that runs a script calling gh.ts's hands it the App's token;
//   - the worker brief tells agents to use intent.pr, never `gh pr create`.
// No App key ever leaves CI and live: nothing reads one outside a create-github-app-token step.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

type Step = {
	id?: string;
	uses?: string;
	run?: string;
	with?: Record<string, string>;
	env?: Record<string, string>;
};
type Workflow = {
	on: Record<string, { inputs?: Record<string, unknown> }>;
	jobs: Record<string, { steps?: Step[] }>;
};

const tracked = () =>
	Bun.spawnSync(['git', 'ls-files']).stdout.toString().split('\n').filter(Boolean);
const workflow = (path: string) => Bun.YAML.parse(readFileSync(path, 'utf8')) as Workflow;
const isTest = (f: string) => /(^|\/)(gates|test|e2e)\/|\.test\.tsx?$/.test(f);

/** Steps that hand GH_TOKEN the token of a create-github-app-token step in the same job. */
const appTokenSteps = (w: Workflow) =>
	Object.values(w.jobs).flatMap((job) => {
		const app = new Set(
			(job.steps ?? [])
				.filter((s) => s.uses?.startsWith('actions/create-github-app-token@'))
				.map((s) => s.id)
		);
		return (job.steps ?? []).filter((s) => {
			const m = /steps\.([\w-]+)\.outputs\.token/.exec(s.env?.GH_TOKEN ?? '');
			return !!m && app.has(m[1]);
		});
	});

test('only live and gh.ts open PRs, and every script that uses gh.ts runs with the App token', () => {
	const files = tracked().filter((f) => /\.(ts|tsx|sh|yml|md)$/.test(f) && !isTest(f));
	const creates = files.filter((f) =>
		/gh\s+pr\s+create|'pr',\s*'create'|POST[^\n]*\/pulls\b/.test(readFileSync(f, 'utf8'))
	);
	expect(creates).toEqual(['api/forge-pr.ts', 'scripts/gh.ts']);
	// The scripts that hand gh.ts's openPr to the rest: promote-run and revert-pr.
	const openers = files.filter(
		(f) => f.startsWith('scripts/') && /\bgh\.openPr\b/.test(readFileSync(f, 'utf8'))
	);
	expect(openers).toContain('scripts/promote-run.ts');
	const workflows = files.filter((f) => f.startsWith('.github/workflows/'));
	for (const script of openers) {
		let runs = 0;
		for (const f of workflows) {
			const w = workflow(f);
			const safe = new Set(appTokenSteps(w));
			for (const s of Object.values(w.jobs).flatMap((j) => j.steps ?? []))
				if (s.run?.includes(script)) {
					runs++;
					expect(safe.has(s), `${f}: ${script} runs without the App token`).toBe(true);
				}
		}
		expect(runs, `${script} is run by a workflow`).toBeGreaterThan(0);
	}
});

test('agents ask live for their PR; they never create it themselves', () => {
	// I-217, I-299: the brief a worker follows is cloud/worker.md; it runs intent.pr, never gh pr create.
	const brief = readFileSync('cloud/worker.md', 'utf8');
	expect(brief).toContain('`intent.pr`');
	expect(brief).not.toMatch(/gh pr create|workflow run/);
	const op = readFileSync('api/ops/intent-pr.ts', 'utf8');
	expect(op).toContain("kind: 'pr'");
	expect(op).toContain('heldBranch');
});

test('no App key outside CI: nothing reads it but the token-minting step', () => {
	const files = tracked().filter((f) => /\.(ts|tsx|sh|yml|json)$/.test(f) && !isTest(f));
	const readers = files.filter((f) => /MAIA_BOT_PRIVATE_KEY/.test(readFileSync(f, 'utf8')));
	for (const f of readers) {
		// I-381: live's deploy hands it through its own action (.github/actions) to the neon deploy step.
		if (f.startsWith('.github/workflows/') || f.startsWith('.github/actions/')) continue;
		// The API reads it on live only (the judge's check runs); never a script on an agent machine.
		expect(f.startsWith('api/') || f === 'neon.ts', `${f} reads the App key`).toBe(true);
	}
});
