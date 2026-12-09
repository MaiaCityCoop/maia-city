// G (I-219) What serves is what the signed commit built. Each deploy attests the API bundle and
// the site's manifest to its commit and workflow (GitHub artifact attestations, Sigstore) before
// it ships them; /health names the bundle's sha256 next to the commit; the reconcile pass accepts
// live's bundle only with an attestation from deploy.yml on live for that very commit, and the
// deploy refuses a live commit no passkey-signed release covers (I-11). Planted: a bundle built
// from another commit, by another workflow, on another branch or in another repository, or with
// no attestation at all, is named.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { verify, type Statement } from '../scripts/provenance';

const read = (f: string) => readFileSync(f, 'utf8');
const COMMIT = 'c'.repeat(40);
const BUNDLE = 'b'.repeat(64);

const statement = (
	over: { commit?: string; path?: string; ref?: string; repo?: string } = {}
): Statement => ({
	subject: [{ name: 'index.mjs', digest: { sha256: BUNDLE } }],
	predicate: {
		buildDefinition: {
			externalParameters: {
				workflow: {
					ref: over.ref ?? 'refs/heads/live',
					repository: `https://github.com/${over.repo ?? 'MaiaCityCoop/maia.city'}`,
					path: over.path ?? '.github/workflows/deploy.yml'
				}
			},
			resolvedDependencies: [
				{
					uri: 'git+https://github.com/MaiaCityCoop/maia.city@refs/heads/live',
					digest: { gitCommit: over.commit ?? COMMIT }
				}
			]
		}
	}
});

test('the deploy attests the API bundle and the site before it ships them', () => {
	const deploy = read('.github/workflows/deploy.yml');
	expect(deploy).toMatch(/\n {2}id-token: write\n/);
	expect(deploy).toMatch(/\n {2}attestations: write\n/);
	const action = read('.github/actions/deploy-env/action.yml');
	const at = (s: string) => {
		const i = action.indexOf(s);
		expect(i, s).toBeGreaterThan(-1);
		return i;
	};
	// The bundle is stamped and attested after it is built and before it is deployed.
	expect(at('bun run build:fn')).toBeLessThan(at('MAIA_BUNDLE=$(sha256sum dist/fn/index.mjs'));
	expect(at('MAIA_BUNDLE=$(sha256sum dist/fn/index.mjs')).toBeLessThan(
		at('- name: Deploy services')
	);
	expect(at('subject-path: dist/fn/index.mjs')).toBeLessThan(at('- name: Deploy services'));
	// The site's manifest covers every file, is served with it, and is attested; publishing comes
	// after the action, in deploy.yml.
	expect(at('bun run build && touch build/.nojekyll')).toBeLessThan(at('> build-manifest.txt'));
	expect(action).toContain('cp build-manifest.txt build/build-manifest.txt');
	expect(at('> build-manifest.txt')).toBeLessThan(at('subject-path: build-manifest.txt'));
	expect(deploy.indexOf('uses: ./.github/actions/deploy-env')).toBeLessThan(
		deploy.indexOf('peaceiris/actions-gh-pages')
	);
	expect(action.match(/uses: actions\/attest-build-provenance@v2/g)).toHaveLength(2);
});

test('/health names the bundle it serves next to the commit', async () => {
	process.env.MAIA_COMMIT = COMMIT;
	process.env.MAIA_BUNDLE = BUNDLE;
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-provenance-${process.pid}`
	});
	try {
		const app = (await import('../api/index')).default as {
			request: (path: string) => Promise<Response>;
		};
		const health = (await (await app.request('/health')).json()) as Record<string, unknown>;
		expect([health.commit, health.bundle]).toEqual([COMMIT, BUNDLE]);
	} finally {
		await local.stop();
	}
});

test('live is accepted only with an attestation from deploy.yml on live for its very commit', () => {
	const health = { commit: COMMIT, bundle: BUNDLE };
	expect(verify(health, [statement()], 'live')).toEqual([]);
	// One good attestation among others is enough.
	expect(verify(health, [statement({ ref: 'refs/heads/next' }), statement()], 'live')).toEqual([]);
	const one = (s: Statement) => verify(health, [s], 'live')[0] ?? '';
	expect(one(statement({ commit: 'd'.repeat(40) }))).toContain(
		`built from ${'d'.repeat(40)}, but live says ${COMMIT}`
	);
	expect(one(statement({ path: '.github/workflows/evil.yml' }))).toContain(
		'built by .github/workflows/evil.yml'
	);
	expect(one(statement({ ref: 'refs/heads/next' }))).toContain(
		'built on refs/heads/next, not refs/heads/live'
	);
	expect(one(statement({ repo: 'someone/fork' }))).toContain(
		'built in https://github.com/someone/fork'
	);
	expect(verify(health, [], 'live')).toEqual([`no attestation for live's bundle sha256:${BUNDLE}`]);
	const other = { ...statement(), subject: [{ name: 'x', digest: { sha256: 'e'.repeat(64) } }] };
	expect(verify(health, [other], 'live')).toEqual([
		`no attestation for live's bundle sha256:${BUNDLE}`
	]);
	expect(verify({ commit: COMMIT, bundle: null }, [], 'live')).toEqual([
		'live does not name the bundle it serves'
	]);
	expect(verify({ bundle: BUNDLE }, [statement()], 'live')).toEqual([
		'live does not name the commit it serves'
	]);
});

test('the reconcile pass checks live every run', () => {
	expect(read('.github/workflows/reconcile.yml')).toContain('bun scripts/provenance.ts live');
});
