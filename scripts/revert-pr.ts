// I-22: the revert job's entry point. Runs on main's checkout after the gates job blamed a
// commit, with the GitHub App's token (GH_TOKEN), so its PR triggers the required checks.
// No package imports: this job never runs `bun install`.
import { openRevert, type Forge } from './revert';

const DIR = process.argv[2] ?? '.';
const env = (k: string) => process.env[k] ?? '';

function sh(cmd: string[]) {
	const p = Bun.spawnSync(cmd, { cwd: DIR });
	return { code: p.exitCode, out: p.stdout.toString().trim(), err: p.stderr.toString().trim() };
}
function must(cmd: string[]) {
	const r = sh(cmd);
	if (r.code !== 0) throw new Error(`${cmd.slice(0, 3).join(' ')}: ${r.err}`);
	return r.out;
}

const forge: Forge = {
	// ls-remote exits 2 when no such branch exists.
	branchExists: async (b) =>
		sh(['git', 'ls-remote', '--exit-code', '--heads', 'origin', b]).code === 0,
	push: async (b) => void must(['git', 'push', 'origin', b]),
	openPr: async (o) => {
		const url = must([
			'gh',
			'pr',
			'create',
			'--base',
			o.base,
			'--head',
			o.branch,
			'--title',
			o.title,
			'--body',
			o.body
		]);
		const n = /\/pull\/(\d+)/.exec(url)?.[1];
		if (!n) throw new Error(`no PR number in "${url}"`);
		return Number(n);
	},
	autoMerge: async (pr) => void must(['gh', 'pr', 'merge', String(pr), '--auto', '--squash'])
};

const pr = Number(env('GUILTY_PR'));
const r = await openRevert({
	dir: DIR,
	base: must(['git', 'rev-parse', 'HEAD']),
	guilty: { sha: env('GUILTY_SHA'), subject: env('GUILTY_SUBJECT'), pr: pr || null },
	intent: env('GUILTY_INTENT') || null,
	gates: env('GUILTY_GATES').split(',').filter(Boolean),
	forge
});
if ('pr' in r) console.log(`Opened revert PR #${r.pr} with auto-merge`);
else console.log(`::warning::No revert PR: ${r.skipped}`);
