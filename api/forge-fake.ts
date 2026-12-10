// I-336: the test double of the Forge port, whole by construction.
import type { Forge } from './forge';

/**
 * I-336: a whole Forge for tests, from the methods a test fakes; one it did not fake throws its
 * name when called, so a test never passes on a method it forgot.
 */
export function fakeForge(overrides: Partial<Forge>): Forge {
	const missing = (name: keyof Forge) => () => Promise.reject(new Error(`fake_forge: ${name}`));
	const whole: Forge = {
		check: missing('check'),
		pulls: missing('pulls'),
		commit: missing('commit'),
		tree: missing('tree'),
		history: missing('history'),
		dispatch: missing('dispatch'),
		title: missing('title'),
		branch: missing('branch'),
		compare: missing('compare'),
		raw: missing('raw'),
		autoMerge: missing('autoMerge'),
		openPr: missing('openPr'),
		revert: missing('revert'),
		openPulls: missing('openPulls'),
		pipelineFacts: missing('pipelineFacts'),
		heal: missing('heal'),
		runTimes: missing('runTimes'),
		rulesets: missing('rulesets'),
		attestations: missing('attestations')
	};
	return { ...whole, ...overrides };
}
