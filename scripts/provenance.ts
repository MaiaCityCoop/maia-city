// I-219: what serves is what the signed commit built. Each deploy attests its API bundle and its
// site manifest (GitHub artifact attestations: Sigstore, through the workflow's OIDC identity)
// before it ships them, and /health names the bundle's sha256 next to the commit. This check reads
// an environment's /health, asks GitHub for the attestations of that digest and accepts only one
// made by .github/workflows/deploy.yml on that environment's branch for that very commit; the
// deploy itself refuses a live commit no passkey-signed release covers (I-11). Run by the
// reconcile pass: a bundle that cannot be traced turns it red. Anyone can do the same by hand:
// `gh attestation verify build-manifest.txt --repo MaiaCityCoop/maia.city` on the manifest the site
// serves. No package imports: the reconcile job never runs `bun install`.

export const REPO = 'MaiaCityCoop/maia.city';
export const WORKFLOW = '.github/workflows/deploy.yml';
export const API: Record<'next' | 'live', string> = {
	next: 'https://br-wild-fog-bhxug8xx-api.compute.c-10.eu-central-1.aws.neon.tech',
	live: 'https://br-silent-hall-bh3dqkli-api.compute.c-10.eu-central-1.aws.neon.tech'
};

/** The in-toto statement inside an attestation (SLSA provenance v1), as far as it is read here. */
export type Statement = {
	subject: { name: string; digest: { sha256?: string } }[];
	predicate: {
		buildDefinition: {
			externalParameters: { workflow: { ref: string; repository: string; path: string } };
			resolvedDependencies: { uri?: string; digest: { gitCommit?: string } }[];
		};
	};
};
export type Health = { commit?: string | null; bundle?: string | null };

/** Why the bundle an environment serves cannot be traced to its commit; empty when it can. */
export function verify(health: Health, statements: Statement[], branch: 'next' | 'live'): string[] {
	if (!health.commit) return [`${branch} does not name the commit it serves`];
	if (!health.bundle) return [`${branch} does not name the bundle it serves`];
	const mine = statements.filter((s) => s.subject.some((x) => x.digest.sha256 === health.bundle));
	if (!mine.length) return [`no attestation for ${branch}'s bundle sha256:${health.bundle}`];
	const why = (s: Statement) => {
		const b = s.predicate.buildDefinition;
		const w = b.externalParameters.workflow;
		const built = b.resolvedDependencies.find((d) => d.digest.gitCommit)?.digest.gitCommit;
		if (w.repository !== `https://github.com/${REPO}`) return `built in ${w.repository}`;
		if (w.path !== WORKFLOW) return `built by ${w.path}, not ${WORKFLOW}`;
		if (w.ref !== `refs/heads/${branch}`) return `built on ${w.ref}, not refs/heads/${branch}`;
		if (built !== health.commit) return `built from ${built}, but ${branch} says ${health.commit}`;
		return null;
	};
	const reasons = mine.map(why);
	return reasons.includes(null)
		? []
		: [`${branch}'s bundle sha256:${health.bundle}: ${reasons.join('; ')}`];
}

/** The statements GitHub holds for a digest, decoded from their DSSE envelopes. */
function attestations(digest: string): Statement[] {
	const p = Bun.spawnSync(['gh', 'api', `repos/${REPO}/attestations/sha256:${digest}`]);
	if (p.exitCode !== 0) return []; // 404: GitHub holds none
	const body = JSON.parse(p.stdout.toString()) as {
		attestations: { bundle: { dsseEnvelope: { payload: string } } }[];
	};
	return body.attestations.map(
		(a) => JSON.parse(Buffer.from(a.bundle.dsseEnvelope.payload, 'base64').toString()) as Statement
	);
}

if (import.meta.main) {
	const branch = (process.argv[2] ?? 'live') as 'next' | 'live';
	const health = (await fetch(`${API[branch]}/health`, { signal: AbortSignal.timeout(10_000) })
		.then((r) => r.json())
		// An unreachable or garbled /health is a warning below, not a verdict on provenance.
		.catch(() => null)) as Health | null;
	if (!health) {
		console.log(`::warning::${branch} did not answer /health; provenance not checked`);
		process.exit(0);
	}
	// Bootstrap: an API from before I-219 has no bundle field at all; it is checked once it does.
	if (!('bundle' in health)) {
		console.log(`::warning::${branch} serves an API from before I-219: no bundle to check yet`);
		process.exit(0);
	}
	const problems = verify(health, health.bundle ? attestations(health.bundle) : [], branch);
	for (const p of problems) console.log(`::error::provenance: ${p}`);
	if (problems.length) process.exit(1);
	console.log(
		`${branch} serves bundle sha256:${health.bundle}, attested by ${WORKFLOW} for ${health.commit}`
	);
}
