// I-382: what a deployed process refuses to start without. Deployed means the Neon adapters: the
// function (api/fn.ts) and the migration or reset that open a real database (getAdapters). PGlite
// (dev, tests, CI) installs its own adapters and never comes here, so it keeps its localhost
// default, its test settings and its fakes. Names settings only; never a value.
import { config, deployedProblems } from '../config';
import { credential, SECRETS, type SecretName } from '../services';

/** Each reason this process may not serve as a deployed environment; empty when it may. */
export function bootProblems(): string[] {
	const problems = deployedProblems();
	// I-401: with a Polar key, the server and organisation are named; live's is production.
	if (credential('polar')) {
		const want = config.env === 'live' ? 'production' : 'sandbox';
		if (!process.env.POLAR_SERVER) problems.push('POLAR_SERVER is not set, and Polar needs it');
		else if (config.polar.environment !== want)
			problems.push(`POLAR_SERVER must be ${want} on ${config.env}`);
		if (!config.polar.organizationId)
			problems.push('POLAR_ORGANIZATION_ID is not set, and Polar needs it');
	}
	if (config.env === 'live')
		for (const name of Object.keys(SECRETS) as SecretName[]) {
			const secret: { env: string; live?: 'required' } = SECRETS[name];
			if (secret.live === 'required' && !credential(name))
				problems.push(`${secret.env} is not set, and live needs it`);
		}
	return problems;
}

/** Throws, naming every missing or forbidden setting, unless this process may serve as deployed. */
export function assertDeployed() {
	const problems = bootProblems();
	if (problems.length) throw new Error(`Refusing to start: ${problems.join('; ')}`);
}
