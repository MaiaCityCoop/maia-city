// I-60: a hung run must end by itself. Counts workflow jobs without timeout-minutes in
// .github/workflows (GitHub's default is 6 hours, which held the queue on 2026-12-07). A job that
// calls a reusable workflow (uses:) takes its timeouts from that workflow's own jobs, so it is
// not counted. Prints the count; the rule is == 0.
import { files, report, text } from './lib';

const found: string[] = [];
const DIR = '.github/workflows';
for (const path of files(DIR)) {
	const f = path.slice(DIR.length + 1);
	if (!/^[^/]+\.ya?ml$/.test(f)) continue;
	const wf = Bun.YAML.parse(text(path)) as {
		jobs?: Record<string, { uses?: string; 'timeout-minutes'?: unknown }>;
	};
	for (const [name, job] of Object.entries(wf?.jobs ?? {})) {
		if (job.uses || job['timeout-minutes'] !== undefined) continue;
		found.push(`${f}: job ${name} has no timeout-minutes`);
	}
}
report(found);
