// G (I-405) Merges never wait on each other (gates/pipeline-architecture.md, rule 2): no branch
// ruleset requires a PR to be up to date with its base, and none puts PRs through a merge queue.
// A PR whose own checks pass merges; main measures every gate after it (G-346) and heals itself.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';

type Rule = { type: string; parameters?: Record<string, unknown> };
const DIR = '.github/rulesets';
const rulesets = readdirSync(DIR)
	.filter((f) => f.endsWith('.json'))
	.map((file) => ({
		file,
		rules: (JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')).rules ?? []) as Rule[]
	}));

test('the rulesets are read, main among them', () => {
	expect(rulesets.map((r) => r.file)).toContain('checks-main.json');
});

test('no ruleset requires a branch to be up to date before it merges', () => {
	const strict = rulesets.flatMap(({ file, rules }) =>
		rules
			.filter((r) => r.type === 'required_status_checks')
			.filter((r) => r.parameters?.strict_required_status_checks_policy !== false)
			.map(() => file)
	);
	expect(strict).toEqual([]);
});

test('no ruleset puts PRs through a merge queue', () => {
	const queued = rulesets.flatMap(({ file, rules }) =>
		rules.filter((r) => r.type === 'merge_queue').map(() => file)
	);
	expect(queued).toEqual([]);
});
