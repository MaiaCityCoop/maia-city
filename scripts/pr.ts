// I-124: how an agent opens its pull request. It never creates the PR itself: that would make
// the person whose login it uses the author, and mail them for every merge. It dispatches the
// open-pr workflow, which opens (or updates) the PR as avenMAIA with the App's token minted in
// CI, then waits (every 30 s at most, I-105) until GitHub shows the PR and prints its URL.
//   bun scripts/pr.ts --title "What changed (I-123)" [--body "..." | --body-file path] [--branch b]
// Push the branch first. No App key is ever on this machine.
// An intent PR into main lands by squash (live switches auto-merge on, I-56, I-251): one commit per intent whose
// subject ends in "(#PR)". Never merge one with --merge; only promotions keep merge commits (I-141).
import { readFileSync } from 'node:fs';
import { openPrOf } from './gh';
import { retry } from '../api/retry';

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
		'-f',
		`branch=${checkBranch(o.branch)}`,
		'-f',
		`title=${o.title}`,
		'-f',
		`body=${o.body}`
	];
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
	const pr = await retry(
		async () => {
			const n = openPrOf(sh, branch);
			if (!n) throw new Error('the PR is not open yet');
			return n;
		},
		{ attempts: 20, baseMs: 30_000, maxMs: 60_000, minMs: () => 30_000 }
	);
	const url = sh(['gh', 'pr', 'view', String(pr), '--json', 'url', '-q', '.url']).out;
	console.log(url);
}
