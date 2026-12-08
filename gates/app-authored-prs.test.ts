// G (I-124) Agents' pull requests are authored by avenMAIA, the GitHub App, never by a person.
// Samuel was mailed for every merge because agents opened PRs under his account. Now:
//   - an agent runs scripts/pr.ts, which only dispatches the open-pr workflow and waits for it;
//   - that workflow opens (or updates) the PR with the App's own short-lived token, minted in CI;
//   - the only code that opens a PR is scripts/gh.ts's openPr, and every workflow step that runs
//     a script calling it hands it the App's token, never a personal one;
//   - the worker brief and the mod tell agents to use scripts/pr.ts, not `gh pr create`.
// No App key ever leaves CI: nothing here reads one outside a create-github-app-token step.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { opensPr } from '../mods/maia/hooks/own';
import { dispatchArgs } from '../scripts/pr';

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

test('the open-pr workflow opens the PR with the App token minted in CI', () => {
	const w = workflow('.github/workflows/open-pr.yml');
	expect(Object.keys(w.on)).toEqual(['workflow_dispatch']);
	expect(Object.keys(w.on.workflow_dispatch.inputs ?? {}).sort()).toEqual([
		'body',
		'branch',
		'title'
	]);
	const minted = Object.values(w.jobs).flatMap((j) =>
		(j.steps ?? []).filter((s) => s.uses?.startsWith('actions/create-github-app-token@'))
	);
	expect(minted.length).toBe(1);
	expect(minted[0].with?.['private-key']).toBe('${{ secrets.MAIA_BOT_PRIVATE_KEY }}');
	const opens = appTokenSteps(w).filter((s) => s.run?.includes('scripts/open-pr.ts'));
	expect(opens.length).toBe(1);
});

test('only gh.ts opens PRs, and every script that uses it runs with the App token', () => {
	const files = tracked().filter((f) => /\.(ts|tsx|sh|yml|md)$/.test(f) && !isTest(f));
	const creates = files.filter((f) =>
		/gh\s+pr\s+create|'pr',\s*'create'|POST[^\n]*\/pulls\b/.test(readFileSync(f, 'utf8'))
	);
	expect(creates).toEqual(['scripts/gh.ts']);
	// The scripts that hand gh.ts's openPr to the rest: promote-run, revert-pr, open-pr.
	const openers = files.filter(
		(f) => f.startsWith('scripts/') && /\bgh\.openPr\b/.test(readFileSync(f, 'utf8'))
	);
	expect(openers).toContain('scripts/open-pr.ts');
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

test('agents dispatch the workflow; they never create the PR themselves', () => {
	const args = dispatchArgs({ branch: 'aven/i-124-x', title: 'T (I-124)', body: 'B' });
	expect(args.slice(0, 6)).toEqual(['gh', 'workflow', 'run', 'open-pr.yml', '--ref', 'main']);
	expect(args).toContain('branch=aven/i-124-x');
	expect(args).toContain('title=T (I-124)');
	expect(args.join(' ')).not.toMatch(/pr create/);
	expect(() => dispatchArgs({ branch: 'main', title: 'x', body: '' })).toThrow();
	const brief = readFileSync('mods/maia/hooks/register.tsx', 'utf8');
	expect(brief).toContain('bun scripts/pr.ts');
	expect(brief).not.toMatch(/open one PR into main with gh\b/);
	// The mod still records the PR when an agent opens it the new way.
	expect(opensPr('bun scripts/pr.ts --title "T (I-124)" --body b')).toBe(true);
	expect(opensPr('gh pr list')).toBe(false);
});

test('no App key outside CI: nothing reads it but the token-minting step', () => {
	const files = tracked().filter((f) => /\.(ts|tsx|sh|yml|json)$/.test(f) && !isTest(f));
	const readers = files.filter((f) => /MAIA_BOT_PRIVATE_KEY/.test(readFileSync(f, 'utf8')));
	for (const f of readers) {
		if (f.startsWith('.github/workflows/')) continue;
		// The API reads it on live only (the judge's check runs); never a script on an agent machine.
		expect(f.startsWith('api/') || f === 'neon.ts', `${f} reads the App key`).toBe(true);
	}
});
