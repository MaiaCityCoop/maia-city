// G (I-151) Keys whose value differs between next and live are environment secrets, read only
// where an environment decides them. POLAR_API_KEY and POSTMARK_MAIL_KEY are held by the GitHub
// environments next and live under one name each; a workflow reads them only inside a job that
// runs in an environment (never in a workflow-level env, where only the repo copy exists), plainly,
// with no branch ternary choosing between them. Every other secret stays a repo secret (Samuel,
// 2026-12-08).
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PER_ENVIRONMENT = ['POLAR_API_KEY', 'POSTMARK_MAIL_KEY'];
const DIR = '.github/workflows';
const flows = readdirSync(DIR)
	.filter((f) => /\.ya?ml$/.test(f))
	.map((f) => ({ file: f, text: readFileSync(`${DIR}/${f}`, 'utf8') }));

/** Every place a value reads `secrets.<key>`, as [path, value]. */
function reads(node: any, key: string, path: string[] = []): [string[], string][] {
	if (typeof node === 'string') return node.includes(`secrets.${key}`) ? [[path, node]] : [];
	if (!node || typeof node !== 'object') return [];
	return Object.entries(node).flatMap(([k, v]) => reads(v, key, [...path, k]));
}

test('the per-environment keys are read only inside jobs that run in an environment', () => {
	let seen = 0;
	for (const { file, text } of flows) {
		const flow = (Bun as any).YAML.parse(text);
		for (const key of PER_ENVIRONMENT) {
			// Not at the top: a workflow-level env cannot see an environment's secrets.
			expect(reads(flow.env ?? {}, key), `${file}: top-level env reads ${key}`).toEqual([]);
			for (const [name, job] of Object.entries<any>(flow.jobs ?? {})) {
				const found = reads(job, key);
				seen += found.length;
				if (!found.length) continue;
				expect(
					job.environment,
					`${file}: job ${name} reads ${key} outside an environment`
				).toBeTruthy();
				// Plainly: the environment decides the value, no branch picks it.
				for (const [, value] of found) expect(value).toBe(`\${{ secrets.${key} }}`);
			}
		}
	}
	// The deploy reads both, so the check has something to check.
	expect(seen).toBeGreaterThanOrEqual(2);
});

test('the deploy job runs in the environment of its own branch and reads both keys', () => {
	const deploy = (Bun as any).YAML.parse(readFileSync(`${DIR}/deploy.yml`, 'utf8'));
	const job = deploy.jobs.deploy;
	expect(job.environment.name).toBe('${{ github.ref_name }}');
	expect(job.env.POLAR_API_KEY).toBe('${{ secrets.POLAR_API_KEY }}');
	expect(job.env.POSTMARK_SERVER_TOKEN).toBe('${{ secrets.POSTMARK_MAIL_KEY }}');
	expect(deploy.env.POLAR_API_KEY).toBeUndefined();
});

test('shared and live-only keys stay repo secrets, read as before', () => {
	const text = readFileSync(`${DIR}/deploy.yml`, 'utf8');
	for (const key of ['MAIA_BOT_APP_ID', 'ZERNIO_API_KEY', 'REDPILL_API_KEY'])
		expect(text).toContain(`${key}: \${{ github.ref_name == 'live' && secrets.${key} || '' }}`);
});
