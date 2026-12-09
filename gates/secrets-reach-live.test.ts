// G (I-230) Every secret the API reads reaches the deployed function. A secret travels through
// three lists: the registry (api/services/registry.ts), deploy.yml (GitHub's secret into the job's
// environment) and neon.ts (the job's environment into the function). I-220's webhook secret was in
// the first two and not in neon.ts, so live never had it and refused every delivery (401). The
// registry stays the one list: each secret an api file owns is in both of the others, unless the
// registry says Neon provides it (deploy: 'neon') or it is never deployed (deploy: false).
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SECRETS, type Secret } from '../api/services/registry';

const neon = readFileSync('neon.ts', 'utf8');
const deploy = readFileSync('.github/workflows/deploy.yml', 'utf8');
const deployed = (Object.values(SECRETS) as Secret[]).filter(
	(s) => s.owners.some((o) => o.startsWith('api/')) && s.deploy === undefined
);

test('every api secret is handed to the function by neon.ts', () => {
	expect(deployed.length).toBeGreaterThan(0);
	const missing = deployed
		.map((s) => s.env)
		.filter((env) => !new RegExp(`\\b${env}: \\{\\s*value: process\\.env\\.${env}\\b`).test(neon));
	expect(missing).toEqual([]);
});

test('every api secret is passed from GitHub by deploy.yml', () => {
	const missing = deployed
		.map((s) => s.env)
		.filter((env) => !new RegExp(`^\\s+${env}: \\$\\{\\{.*secrets\\.\\w+`, 'm').test(deploy));
	expect(missing).toEqual([]);
});

test("the webhook secret is among them: I-220's 401 cannot come back", () => {
	expect(deployed.map((s) => s.env)).toContain('MAIA_GITHUB_WEBHOOK_SECRET');
});
