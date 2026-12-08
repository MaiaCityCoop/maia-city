// I-93: no CI job may hold the queue for long. Prints the largest timeout-minutes of any job in
// .github/workflows (G-60 makes every job set one). 30 on 2026-12-08; the rule is <= 30.
import { readdirSync, readFileSync } from 'node:fs';

const DIR = '.github/workflows';
let max = 0;
for (const f of readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f))) {
	const wf = Bun.YAML.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as {
		jobs?: Record<string, { 'timeout-minutes'?: unknown }>;
	};
	for (const [name, job] of Object.entries(wf?.jobs ?? {})) {
		const t = Number(job['timeout-minutes'] ?? 0);
		if (t > 30) console.error(`${f}: job ${name} allows ${t} minutes`);
		max = Math.max(max, t);
	}
}
console.log(max);
