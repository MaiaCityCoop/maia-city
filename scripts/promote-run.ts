// I-56: the promote job's entry point, on main's checkout with the App token, so its push
// triggers the deploy and gate runs. FROM, TO and SHA come from the workflow event.
// No package imports: this job never runs `bun install`.
import { promote } from './promote';

const env = (k: string) => process.env[k] ?? '';
const DIR = process.argv[2] ?? '.';

const r = await promote({
	dir: DIR,
	from: env('FROM'),
	to: env('TO'),
	sha: env('SHA'),
	push: async (branch) => {
		const p = Bun.spawnSync(['git', 'push', 'origin', `${branch}:${branch}`], { cwd: DIR });
		if (p.exitCode !== 0) throw new Error(`push ${branch}: ${p.stderr.toString().trim()}`);
	}
});
if ('merged' in r)
	console.log(`Promoted ${env('SHA').slice(0, 7)} to ${env('TO')} as ${r.merged.slice(0, 7)}`);
else console.log(`::warning::No promotion to ${env('TO')}: ${r.skipped}`);
