// I-124: how an agent opens its pull request. It never creates the PR itself: that would make
// the person whose login it uses the author, and mail them for every merge. It dispatches the
// open-pr workflow, which opens (or updates) the PR as avenMAIA with the App's token minted in
// CI, then waits (a look every 30 s at most, I-105) until GitHub shows the PR ready and prints its
// URL. I-269: it asks GitHub's REST API, naming the repository, because a cloud sandbox refuses
// GraphQL (which `gh pr list` uses) and may point origin at a proxy; a refused call fails at once.
//   bun scripts/pr.ts --title "What changed (I-123)" [--body "..." | --body-file path] [--branch b]
// Push the branch first. No App key is ever on this machine.
// An intent PR into main lands by squash (live switches auto-merge on, I-56, I-251): one commit per intent whose
// subject ends in "(#PR)". Never merge one with --merge; only promotions keep merge commits (I-141).
import { readFileSync } from 'node:fs';
import { retry } from '../api/retry';
import { REPO, type Sh } from './gh';

const PROTECTED = new Set(['main', 'next', 'live']);

/** Only a feature branch may get an agent PR; a name gh would read as a flag never passes. */
export function checkBranch(branch: string) {
	if (!/^[\w][\w./-]*$/.test(branch) || PROTECTED.has(branch))
		throw new Error(`not a branch an agent PR may come from: "${branch}"`);
	return branch;
}

/** The dispatch of the open-pr workflow: main's own workflow file, the branch as an input. */
export function dispatchArgs(o: { branch: string; title: string; body: string }) {
	if (!o.title.trim()) throw new Error('a PR needs a title');
	return [
		'gh',
		'workflow',
		'run',
		'open-pr.yml',
		'--ref',
		'main',
		'--repo',
		REPO,
		'-f',
		`branch=${checkBranch(o.branch)}`,
		'-f',
		`title=${o.title}`,
		'-f',
		`body=${o.body}`
	];
}

class NotYet extends Error {}

/**
 * Waits until the branch's PR is open and not a draft (the open-pr workflow marks a cloud
 * worker's draft ready), then returns its URL. Looks at once, then every 15 s for 3 minutes.
 */
export async function waitForPr(
	sh: Sh,
	o: { branch: string; sleep?: (ms: number) => Promise<void> }
): Promise<string> {
	const owner = REPO.split('/')[0];
	const look = async () => {
		const r = sh(['gh', 'api', `repos/${REPO}/pulls?head=${owner}:${o.branch}&state=open`]);
		if (r.code !== 0) throw new Error(`gh api repos/${REPO}/pulls: ${r.err || r.out}`);
		const pr = (JSON.parse(r.out || '[]') as { number: number; draft: boolean }[])[0];
		if (!pr || pr.draft) throw new NotYet(pr ? `#${pr.number} is still a draft` : 'not open yet');
		return `https://github.com/${REPO}/pull/${pr.number}`;
	};
	return retry(look, {
		attempts: 12,
		baseMs: 15_000,
		minMs: () => 15_000,
		maxMs: 15_000,
		sleep: o.sleep,
		retryIf: (e) => e instanceof NotYet
	}).catch((e) => {
		if (!(e instanceof NotYet)) throw e;
		throw new Error(
			`no ready PR from ${o.branch} after about 3 minutes (${e.message}): see the Open PR runs at https://github.com/${REPO}/actions/workflows/open-pr.yml`
		);
	});
}

const sh = (cmd: string[]) => {
	const p = Bun.spawnSync(cmd);
	return { code: p.exitCode, out: p.stdout.toString().trim(), err: p.stderr.toString().trim() };
};

function flag(args: string[], name: string) {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const branch = flag(args, '--branch') ?? sh(['git', 'branch', '--show-current']).out;
	const file = flag(args, '--body-file');
	const body = file ? readFileSync(file, 'utf8') : (flag(args, '--body') ?? '');
	const sent = sh(dispatchArgs({ branch, title: flag(args, '--title') ?? '', body }));
	if (sent.code !== 0) throw new Error(`gh workflow run open-pr.yml: ${sent.err}`);
	const url = await waitForPr(sh, { branch });
	console.log(url);
}
