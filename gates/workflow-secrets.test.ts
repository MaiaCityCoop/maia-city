// G (I-381) Live's secrets reach only live, and only the steps that use them. A repository secret is
// readable by any workflow on any branch, so the workflows keep four rules (scripts/workflow-
// secrets.ts): no workflow-level env reads a secret; every action from another repository is
// pinned by commit SHA; nothing runs @latest; a live-only secret is read on a step, in a job that
// runs in an environment, only where that environment is live. The repository has no break; each
// kind of break is caught; the live deploy hands its secrets to the two steps that use them.
import { expect, test } from 'bun:test';
import { SECRETS } from '../api/services/registry';
import {
	breaks as breaksOf,
	files,
	liveOnly,
	unpinned,
	type Flow
} from '../scripts/workflow-secrets';

const LIVE_ONLY = liveOnly(SECRETS);
const breaks = (file: string, flow: Flow, text: string) => breaksOf(file, flow, text, LIVE_ONLY);

const SHA = '0c5077e51419868618aeaa5fe8019c62421857d6';
const guard = (k: string) => `\${{ github.ref_name == 'live' && secrets.${k} || '' }}`;

test("the repository's workflows and actions break none of the four rules", () => {
	expect(files().flatMap(({ file, flow, text }) => breaks(file, flow, text))).toEqual([]);
});

test('the live deploy hands its secrets to the steps that use them, and only those', () => {
	const all = files();
	const deploy = all.find((f) => f.file.endsWith('workflows/deploy.yml'))!;
	const job = deploy.flow.jobs!.deploy as any;
	expect(job.environment.name).toBe('${{ github.ref_name }}');
	const env = (s: any) => ({ ...(s.env ?? {}), ...(s.with ?? {}) });
	const readers = job.steps.filter((s: any) =>
		Object.values(env(s)).some((v) => /secrets\./.test(String(v)))
	);
	const names = readers.map((s: any) => s.name ?? s.uses);
	// The deploy action (the function's env), the Zernio webhook, the next-only contract and the pages.
	// The registry marks them (github: 'live'); the App key joins once I-321 and I-352 land.
	expect(LIVE_ONLY).toContain('BETTER_AUTH_SECRET');
	expect(LIVE_ONLY).toContain('MAIA_CLOUD_WORKER_FIRE_TOKEN_3');
	for (const k of LIVE_ONLY)
		expect(readers.filter((s: any) => env(s)[k] === guard(k)).length, k).toBeGreaterThan(0);
	expect(names).toContain('./.github/actions/deploy-env');
	expect(names).toContain('Zernio webhook');
	// The action passes them to the one step that deploys the function.
	const action = all.find((f) => f.file.endsWith('deploy-env/action.yml'))!;
	const users = action.flow.runs!.steps!.filter((s: any) =>
		Object.values(s.env ?? {}).some((v) => /inputs\.BETTER_AUTH_SECRET/.test(String(v)))
	);
	expect(users.map((s: any) => s.name)).toEqual(['Deploy services (neon.ts)']);
	expect(deploy.text).not.toMatch(/^env:[\s\S]*?\n {2}\w+: \$\{\{[^\n]*secrets\./m);
});

test('each kind of break is caught', () => {
	const at = (flow: Flow, text = '') => breaks('t.yml', flow, text);
	expect(at({ env: { K: '${{ secrets.NEON_API_KEY }}' } })).toEqual([
		't.yml: workflow-level env reads a secret'
	]);
	expect(at({}, 'run: bunx neon@latest deploy')).toEqual(['t.yml: runs a tool @latest']);
	expect(unpinned('actions/checkout@v4')).toBe(
		'uses actions/checkout@v4 is not pinned by commit SHA'
	);
	expect(unpinned(`oven-sh/setup-bun@${SHA}`)).toBeUndefined();
	expect(unpinned('./.github/actions/deploy-env')).toBeUndefined();
	expect(unpinned('MaiaCityCoop/maia.city/.github/workflows/gate-runner.yml@main')).toBeUndefined();
	expect(at({ runs: { steps: [{ uses: 'peaceiris/actions-gh-pages@v4' }] } })).toEqual([
		't.yml: job action uses peaceiris/actions-gh-pages@v4 is not pinned by commit SHA'
	]);
	const k = 'BETTER_AUTH_SECRET';
	expect(
		at({ jobs: { d: { environment: 'live', env: { [k]: `\${{ secrets.${k} }}` } } } })
	).toEqual([`t.yml: job d reads ${k} at job level`]);
	expect(at({ jobs: { d: { steps: [{ env: { [k]: `\${{ secrets.${k} }}` } }] } } })).toEqual([
		`t.yml: job d reads ${k} outside live's environment: \${{ secrets.${k} }}`
	]);
	expect(
		at({ jobs: { d: { environment: 'next', steps: [{ with: { [k]: guard(k) } }] } } })
	).toEqual([`t.yml: job d reads ${k} outside live's environment: ${guard(k)}`]);
	expect(
		at({
			jobs: {
				d: {
					environment: { name: '${{ github.ref_name }}' },
					steps: [{ env: { [k]: `\${{ secrets.${k} }}` } }]
				}
			}
		})
	).toEqual([`t.yml: job d reads ${k} outside live's environment: \${{ secrets.${k} }}`]);
	expect(
		at({ jobs: { d: { environment: 'live', steps: [{ run: `echo \${{ secrets.${k} }}` }] } } })
	).toEqual([`t.yml: job d reads ${k} outside a step's env`]);
	// Allowed: plainly in the live environment, behind the branch in the branch's environment.
	expect(
		at({ jobs: { d: { environment: 'live', steps: [{ env: { [k]: `\${{ secrets.${k} }}` } }] } } })
	).toEqual([]);
	expect(
		at({
			jobs: {
				d: { environment: { name: '${{ github.ref_name }}' }, steps: [{ with: { [k]: guard(k) } }] }
			}
		})
	).toEqual([]);
});
