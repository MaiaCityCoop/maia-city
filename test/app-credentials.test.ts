// I-53: the judge posts 'maia judge' through the GitHub App, so live's function needs the App's
// id and private key. Live only (required on the default branch), from the GitHub secrets the
// deploy sets on live. The PEM is multi-line: neon.ts hands it on as one line with escaped
// newlines, which survives any .env file, and the forge turns it back into a key.
import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';

type Env = Record<string, { value?: string; required?: unknown }>;
async function functionEnv(vars: Record<string, string | undefined>) {
	const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
	const set = (k: string, v: string | undefined) =>
		v === undefined ? delete process.env[k] : (process.env[k] = v);
	for (const [k, v] of Object.entries(vars)) set(k, v);
	try {
		const mod = await import(`../neon.ts?${Math.random()}`);
		const cfg = mod.default as { functions: { api: { env: Env } } };
		return cfg.functions.api.env;
	} finally {
		for (const [k, v] of Object.entries(saved)) set(k, v);
	}
}

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();

test("live's function gets the App id and key, required on the default branch only", async () => {
	const env = await functionEnv({ MAIA_BOT_APP_ID: '123', MAIA_BOT_PRIVATE_KEY: pem });
	expect(env.MAIA_BOT_APP_ID).toEqual({ value: '123', required: 'default-branch' });
	expect(env.MAIA_BOT_PRIVATE_KEY.required).toBe('default-branch');
});

test('the multi-line PEM goes on as one line and comes back as the same key', async () => {
	const env = await functionEnv({ MAIA_BOT_APP_ID: '123', MAIA_BOT_PRIVATE_KEY: pem });
	const line = env.MAIA_BOT_PRIVATE_KEY.value!;
	expect(line).not.toContain('\n');
	// The forge reads it the way it reads it on live (api/forge.ts).
	const forge = readFileSync('api/forge.ts', 'utf8');
	expect(forge).toContain(".replace(/\\\\n/g, '\\n')");
	expect(line.replace(/\\n/g, '\n')).toBe(pem);
	// Unset (next, PRs): nothing is sent.
	expect((await functionEnv({ MAIA_BOT_PRIVATE_KEY: undefined })).MAIA_BOT_PRIVATE_KEY.value).toBe(
		undefined
	);
});

test('the deploy sets the App secrets on live only, on the deploy step (I-381)', () => {
	const wf = Bun.YAML.parse(readFileSync('.github/workflows/deploy.yml', 'utf8')) as {
		jobs: { deploy: { steps: { uses?: string; with?: Record<string, string> }[] } };
	};
	const step = wf.jobs.deploy.steps.find((s) => s.uses === './.github/actions/deploy-env')!;
	for (const k of ['MAIA_BOT_APP_ID', 'MAIA_BOT_PRIVATE_KEY'])
		expect(step.with?.[k]).toBe(`\${{ github.ref_name == 'live' && secrets.${k} || '' }}`);
});
