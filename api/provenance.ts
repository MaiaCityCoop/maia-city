// I-219, I-255: what serves is what the signed commit built. Each deploy attests its API bundle
// (GitHub artifact attestations: Sigstore, through the workflow's OIDC identity) and /health names
// the bundle's sha256 next to the commit. verify accepts a bundle only with an attestation made by
// .github/workflows/deploy.yml on that environment's branch for that very commit. Live's healing
// pass runs it on its own bundle and next's (api/ops/reconcile-live.ts); scripts/provenance.ts runs
// it by hand.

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
