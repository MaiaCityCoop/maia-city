// I-213: the branch rules are code. .github/rulesets/*.json holds every GitHub ruleset as the
// API takes it. The required checks are not written there by hand: `bun scripts/rulesets.ts
// write` generates checks-<branch>.json from api/checks.ts, the one list of them, and the gate
// fails when a file differs from what it generates. A person with admin rights applies the
// files (agents' tokens cannot write rulesets); `bun scripts/rulesets.ts` (run by the reconcile
// pass) fails while GitHub differs from them and prints the commands that apply them.
// 2026-12-09: an agent required 'maia judge' on next and live by hand, nothing posts it there,
// and every release to live stalled for 40 minutes. No package imports: the reconcile job never
// runs `bun install`.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BRANCHES, requiredOn, type Branch } from '../api/checks';

export type Check = { context: string; integration_id?: number };
export type Rule = { type: string; parameters?: Record<string, unknown> };
export type Ruleset = {
	name: string;
	target: string;
	enforcement: string;
	conditions: { ref_name: { include: string[]; exclude: string[] } };
	rules: Rule[];
	bypass_actors: { actor_id: number; actor_type: string; bypass_mode: string }[];
};

export const DIR = '.github/rulesets';

/** The rulesets as the repository says they are, with the file each comes from. */
export function desired(dir = DIR): (Ruleset & { file: string })[] {
	return readdirSync(dir)
		.filter((f) => f.endsWith('.json'))
		.sort()
		.map((f) => ({ ...(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Ruleset), file: f }));
}

/** The ruleset a branch's required checks are, generated from api/checks.ts. */
export function checksRuleset(branch: Branch): Ruleset {
	return {
		name: `checks: ${branch}`,
		target: 'branch',
		enforcement: 'active',
		conditions: { ref_name: { include: [`refs/heads/${branch}`], exclude: [] } },
		rules: [
			{
				type: 'required_status_checks',
				parameters: {
					do_not_enforce_on_create: false,
					strict_required_status_checks_policy: false,
					required_status_checks: requiredOn(branch).map((c) => ({
						context: c.name,
						integration_id: c.app
					}))
				}
			}
		],
		// Only an admin, and only through a PR, may merge into main without them; next and live
		// move by promotion alone.
		bypass_actors:
			branch === 'main'
				? [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'pull_request' }]
				: []
	};
}

/** The generated files: name and text, exactly as `write` leaves them (tabs, trailing newline). */
export const generated = () =>
	BRANCHES.map((b) => ({
		file: `checks-${b}.json`,
		text: `${JSON.stringify(checksRuleset(b), null, '\t')}\n`
	}));

/** The checks a ruleset requires. */
export const checksOf = (r: Pick<Ruleset, 'rules'>): Check[] =>
	r.rules
		.filter((x) => x.type === 'required_status_checks')
		.flatMap((x) => (x.parameters?.required_status_checks as Check[] | undefined) ?? []);

/** A ruleset reduced to what decides who may merge what, in a stable order. */
function shape(r: Ruleset) {
	const sorted = (xs: string[]) => [...xs].sort();
	return {
		target: r.target,
		enforcement: r.enforcement,
		include: sorted(r.conditions.ref_name.include),
		exclude: sorted(r.conditions.ref_name.exclude),
		rules: sorted(
			r.rules.map((x) =>
				x.type === 'required_status_checks'
					? `checks: ${sorted(checksOf({ rules: [x] }).map((c) => `${c.context}@${c.integration_id ?? 'any'}`)).join(', ')}`
					: `${x.type}${x.parameters && x.type !== 'pull_request' ? ` ${JSON.stringify(x.parameters)}` : ''}`
			)
		),
		bypass: sorted(r.bypass_actors.map((b) => `${b.actor_type}:${b.actor_id}:${b.bypass_mode}`))
	};
}

/** How GitHub's rulesets differ from the files, one line per difference; empty when equal. */
export function drift(want: Ruleset[], have: Ruleset[]): string[] {
	const out: string[] = [];
	for (const w of want) {
		const h = have.find((x) => x.name === w.name);
		if (!h) {
			out.push(`${w.name}: missing on GitHub`);
			continue;
		}
		const [a, b] = [shape(w), shape(h)];
		for (const k of Object.keys(a) as (keyof typeof a)[])
			if (JSON.stringify(a[k]) !== JSON.stringify(b[k]))
				out.push(
					`${w.name}: ${k} is ${JSON.stringify(b[k])}, the file says ${JSON.stringify(a[k])}`
				);
	}
	for (const h of have.filter((x) => !want.some((w) => w.name === x.name)))
		out.push(`${h.name}: on GitHub but in no file under ${DIR}`);
	return out;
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
