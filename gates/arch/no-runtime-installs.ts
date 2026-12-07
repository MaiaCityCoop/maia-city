// I-79: CI never installs system packages at run time. 2026-12-07: `playwright install
// --with-deps` pulled apt packages inside the e2e step; a slow Ubuntu mirror took 11 min 42 s for
// 35 MB and the step hit its limit (#180), and the signed release PR #201 sat there 6+ minutes.
// The browser comes from a cache keyed on the Playwright version; the runner image already has
// the system libraries. Counts run steps in .github/workflows and .github/actions that install
// system packages (apt, apt-get, dpkg, yum, apk, brew, or Playwright's --with-deps /
// install-deps). Prints the count; the rule is == 0.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SYSTEM_INSTALL =
	/\b(?:sudo\s+)?(?:apt-get|apt|dpkg|yum|dnf|apk|brew)\s+(?:-\S+\s+)*(?:install|add|-i)\b|--with-deps\b|\binstall-deps\b/;

type Step = { run?: string; name?: string };
type Workflow = {
	jobs?: Record<string, { steps?: Step[] }>;
	runs?: { steps?: Step[] };
};

function files(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? files(join(dir, e.name)) : /\.ya?ml$/.test(e.name) ? [join(dir, e.name)] : []
	);
}

let found = 0;
for (const f of [...files('.github/workflows'), ...files('.github/actions')]) {
	const wf = Bun.YAML.parse(readFileSync(f, 'utf8')) as Workflow;
	const steps = [
		...Object.values(wf?.jobs ?? {}).flatMap((j) => j.steps ?? []),
		...(wf?.runs?.steps ?? [])
	];
	for (const s of steps)
		if (SYSTEM_INSTALL.test(s.run ?? '')) {
			found++;
			console.error(`${f}: step "${s.name ?? s.run?.slice(0, 40)}" installs system packages`);
		}
}
console.log(found);
