// I-219: what serves is what the signed commit built (the rule: api/provenance.ts). This checks an
// environment by hand: it reads /health, asks GitHub for the attestations of that digest and runs
// verify. Live's healing pass does the same every 10 minutes and alarms (I-255). Anyone can also
// run `gh attestation verify build-manifest.txt --repo MaiaCityCoop/maia.city` on the manifest the
// site serves.
import { API, REPO, verify, WORKFLOW, type Health, type Statement } from '../api/provenance';

export * from '../api/provenance';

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
