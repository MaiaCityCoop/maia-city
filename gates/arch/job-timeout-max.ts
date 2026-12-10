// I-93: no CI job may hold the queue for long. Prints the largest timeout-minutes of any job in
// .github/workflows (G-60 makes every job set one). 30 on 2026-12-08; the rule is <= 30.
import { files, text } from './lib';

let max = 0;
const DIR = '.github/workflows';
for (const path of files(DIR)) {
	const f = path.slice(DIR.length + 1);
	if (!/^[^/]+\.ya?ml$/.test(f)) continue;
	const wf = Bun.YAML.parse(text(path)) as {
		jobs?: Record<string, { 'timeout-minutes'?: unknown }>;
	};
	for (const [name, job] of Object.entries(wf?.jobs ?? {})) {
		const t = Number(job['timeout-minutes'] ?? 0);
		if (t > 30) console.error(`${f}: job ${name} allows ${t} minutes`);
		max = Math.max(max, t);
	}
}
console.log(max);
