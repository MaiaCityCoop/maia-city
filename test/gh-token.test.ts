// I-63: gh needs a token. Seen 2026-12-07: Promote ended with "gh pr create: set the GH_TOKEN
// environment variable", because the step running scripts/promote-run.ts had no GH_TOKEN. Every
// workflow step that calls gh, directly or through one of our scripts that calls it, passes the
// App token (or the job's own token) as GH_TOKEN.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';

type Step = { name?: string; run?: string; env?: Record<string, string> };
type Wf = {
	env?: Record<string, string>;
	jobs: Record<string, { env?: Record<string, string>; steps?: Step[] }>;
};

/** Our scripts that call gh themselves, directly or through scripts/gh.ts. */
const usesGh = (script: string) => {
	const src = readFileSync(script, 'utf8');
	return /from '\.\/gh'|\['gh',|'gh'\]|spawnSync\(\['gh'/.test(src);
};
const callsGh = (run: string) =>
	/(^|\s)gh\s/.test(run) ||
	[...run.matchAll(/bun (scripts\/[\w-]+\.ts)/g)].some(([, s]) => usesGh(s));

test('every step that calls gh gets GH_TOKEN', () => {
	const missing: string[] = [];
	for (const f of readdirSync('.github/workflows').filter((f) => /\.ya?ml$/.test(f))) {
		const wf = Bun.YAML.parse(readFileSync(`.github/workflows/${f}`, 'utf8')) as Wf;
		for (const [name, job] of Object.entries(wf.jobs ?? {}))
			for (const s of job.steps ?? []) {
				if (!s.run || !callsGh(s.run)) continue;
				const token = s.env?.GH_TOKEN ?? job.env?.GH_TOKEN ?? wf.env?.GH_TOKEN;
				if (!token) missing.push(`${f} ${name}: ${s.name ?? s.run.slice(0, 40)}`);
			}
	}
	expect(missing).toEqual([]);
});

test('the promote steps use the App token', () => {
	const wf = Bun.YAML.parse(readFileSync('.github/workflows/promote.yml', 'utf8')) as Wf;
	const steps = Object.values(wf.jobs).flatMap((j) => j.steps ?? []);
	const promote = steps.filter((s) => s.run?.includes('scripts/promote-run.ts'));
	expect(promote.length).toBe(2);
	for (const s of promote) expect(s.env?.GH_TOKEN).toBe('${{ steps.app.outputs.token }}');
});
