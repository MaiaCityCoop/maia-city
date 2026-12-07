// I-11: live deploys only a commit a signed release covers. A push to live is a merge of next;
// the release was signed for next's commit, which is the merge's second parent (or the commit
// itself after a fast-forward). Run in the deploy job before anything is published.
export {};

const LIVE_API =
	process.env.LIVE_API_URL ??
	'https://br-silent-hall-bh3dqkli-api.compute.c-10.eu-central-1.aws.neon.tech';

const rev = (ref: string) => {
	const p = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', ref]);
	return p.exitCode === 0 ? p.stdout.toString().trim() : null;
};

// Bootstrap, once: the push that first brings this check to live cannot be checked against live,
// whose API learns /release in that same deploy. It is recognised by live's previous commit
// (the merge's first parent) not having this script yet; every later push is checked.
const before = rev('HEAD^1');
const firstRollout =
	!!before &&
	Bun.spawnSync(['git', 'cat-file', '-e', `${before}:scripts/check-release.ts`]).exitCode !== 0;
if (firstRollout) {
	console.log(
		'::warning::First rollout of the release check (I-11): live had no check before this push.'
	);
	process.exit(0);
}

const candidates = [rev('HEAD^2'), rev('HEAD')].filter((s): s is string => !!s);
for (const sha of candidates) {
	const r = (await fetch(`${LIVE_API}/release/${sha}`)
		.then((x) => x.json())
		.catch(() => ({ signed: false }))) as {
		signed: boolean;
		signed_by?: string;
		name?: string;
	};
	if (r.signed) {
		console.log(`${sha.slice(0, 7)} is release ${r.name}, signed by ${r.signed_by}`);
		process.exit(0);
	}
}
console.error(
	`::error::No signed release covers ${candidates.map((s) => s.slice(0, 7)).join(' or ')}: live deploys only a release signed in the Proposal column (I-11).`
);
process.exit(1);
