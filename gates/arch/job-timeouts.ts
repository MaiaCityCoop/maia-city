// I-60: a hung run must end by itself. Counts workflow jobs without timeout-minutes in
// .github/workflows (GitHub's default is 6 hours, which held the queue on 2026-12-07). A job that
// calls a reusable workflow (uses:) takes its timeouts from that workflow's own jobs, so it is
// not counted. Prints the count; the rule is == 0.
import { readdirSync, readFileSync } from 'node:fs';

const DIR = '.github/workflows';
let missing = 0;
for (const f of readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f))) {
	const wf = Bun.YAML.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as {
		jobs?: Record<string, { uses?: string; 'timeout-minutes'?: unknown }>;
	};
	for (const [name, job] of Object.entries(wf?.jobs ?? {})) {
		if (job.uses || job['timeout-minutes'] !== undefined) continue;
		missing++;
		console.error(`${f}: job ${name} has no timeout-minutes`);
	}
}
console.log(missing);
