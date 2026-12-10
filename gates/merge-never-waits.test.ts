// G (I-405) Merges never wait on each other (gates/pipeline-architecture.md, rule 2): the rulesets
// live holds GitHub to (api/rulesets.ts wanted, I-255) require no up-to-date branch and put no PR
// through a merge queue. A PR whose own checks pass merges; main measures every gate after it
// (G-346) and heals itself.
import { expect, test } from 'bun:test';
import { wanted } from '../api/rulesets';

const rulesets = wanted();

test("the rulesets are read, the branches' checks among them", () => {
	expect(rulesets.length).toBeGreaterThan(1);
});

test('no ruleset requires a branch to be up to date before it merges', () => {
	const strict = rulesets.flatMap((r) =>
		r.rules
			.filter((x) => x.type === 'required_status_checks')
			.filter((x) => x.parameters?.strict_required_status_checks_policy !== false)
			.map(() => r.name)
	);
	expect(strict).toEqual([]);
});

test('no ruleset puts PRs through a merge queue', () => {
	const queued = rulesets.flatMap((r) =>
		r.rules.filter((x) => x.type === 'merge_queue').map(() => r.name)
	);
	expect(queued).toEqual([]);
});
