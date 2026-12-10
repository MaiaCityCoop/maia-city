// I-213: the branch rules are code. .github/rulesets/*.json holds every GitHub ruleset as the
// API takes it; the rules themselves live in api/rulesets.ts (I-255), shared with live. `bun
// scripts/rulesets.ts write` generates checks-<branch>.json from api/checks.ts, and the gate fails
// when a file differs from what it generates. A person with admin rights applies the files
// (agents' tokens cannot write rulesets). `bun scripts/rulesets.ts` checks GitHub against them by
// hand and prints the commands that apply them; live's healing pass raises the same drift as an
// alarm every 10 minutes (I-255). 2026-12-09: an agent required 'maia judge' on next and live by
// hand, nothing posts it there, and every release to live stalled for 40 minutes.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DIR, drift, generated, type Ruleset } from '../api/rulesets';

export * from '../api/rulesets';

/** The rulesets as the repository says they are, with the file each comes from. */
export function desired(dir = DIR): (Ruleset & { file: string })[] {
	return readdirSync(dir)
		.filter((f) => f.endsWith('.json'))
		.sort()
		.map((f) => ({ ...(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Ruleset), file: f }));
}

// --- The check: GitHub's rulesets against the files ----------------------------------------

const REPO = process.env.GITHUB_REPOSITORY ?? 'MaiaCityCoop/maia.city';

function gh(args: string[]) {
	const p = Bun.spawnSync(['gh', ...args]);
	if (p.exitCode !== 0) throw new Error(`gh ${args.join(' ')}: ${p.stderr.toString().trim()}`);
	return JSON.parse(p.stdout.toString()) as unknown;
}

if (import.meta.main && process.argv[2] === 'write') {
	for (const g of generated()) writeFileSync(`${DIR}/${g.file}`, g.text);
	console.log(`Wrote ${generated().length} rulesets from api/checks.ts.`);
} else if (import.meta.main) {
	const ids = gh(['api', `repos/${REPO}/rulesets`]) as { id: number; name: string }[];
	const have = ids.map((r) => gh(['api', `repos/${REPO}/rulesets/${r.id}`]) as Ruleset);
	const want = desired();
	const diff = drift(want, have);
	if (!diff.length) console.log(`GitHub's ${have.length} rulesets match ${DIR}.`);
	else {
		for (const d of diff) console.log(`::error::ruleset drift: ${d}`);
		console.log('An admin applies the files with:');
		for (const h of ids.filter((r) => !want.some((w) => w.name === r.name)))
			console.log(`  gh api -X DELETE repos/${REPO}/rulesets/${h.id}  # ${h.name}`);
		for (const w of want) {
			const id = ids.find((r) => r.name === w.name)?.id;
			console.log(
				id
					? `  gh api -X PUT repos/${REPO}/rulesets/${id} --input ${DIR}/${w.file}`
					: `  gh api -X POST repos/${REPO}/rulesets --input ${DIR}/${w.file}`
			);
		}
		process.exit(1);
	}
}
