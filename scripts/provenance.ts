// I-219: what serves is what the signed commit built (the rule: api/provenance.ts). This checks an
// environment by hand: it reads /health, asks GitHub for the attestations of that digest and runs
// verify. Live's healing pass does the same every 10 minutes and alarms (I-255). Anyone can also
// run `gh attestation verify build-manifest.txt --repo MaiaCityCoop/maia.city` on the manifest the
// site serves.
import { API, REPO, verify, WORKFLOW, type Health, type Statement } from '../api/provenance';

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

function fail(why: string): never {
	console.log(`::error::provenance: ${why}`);
	process.exit(1);
}

if (import.meta.main) {
	// I-400: fails closed. Whatever evidence is missing (/health, its bundle, an attestation) is
	// exit 1 with the missing piece named; there is no bootstrap pass and no warning-only exit.
	const arg = process.argv[2] ?? 'live';
	if (arg !== 'next' && arg !== 'live') fail(`unknown environment '${arg}': next or live`);
	const branch = arg as 'next' | 'live';
	const base = process.env.PROVENANCE_API_URL ?? API[branch];
	const health = (await fetch(`${base}/health`, { signal: AbortSignal.timeout(10_000) })
		.then((r) => (r.ok ? r.json() : null))
		// An unreachable or garbled /health is evidence missing: it fails just below, named.
		.catch(() => null)) as Health | null;
	if (!health || typeof health !== 'object')
		fail(`${branch} did not answer /health at ${base}: nothing to check`);
	if (!('bundle' in health)) fail(`${branch}'s /health names no bundle`);
	const problems = verify(health, health.bundle ? attestations(health.bundle) : [], branch);
	for (const p of problems) console.log(`::error::provenance: ${p}`);
	if (problems.length) process.exit(1);
	console.log(
		`${branch} serves bundle sha256:${health.bundle}, attested by ${WORKFLOW} for ${health.commit}`
	);
}
