// G (I-288) The TLA+ model of the PR pipeline is checked by TLC on every change and says what the
// code does. models/Pipeline.tla follows a PR from its pinned plan (I-76, I-241) through the judge's
// check (I-53, I-144), auto-merge and the judge applying its gate changes (I-14), main's bisect and
// hand-back (I-10, I-22, I-49) and promotion to next and live (I-56, I-24). Three switches name
// how the code behaves today; this gate reads them from the code, so models/Pipeline.cfg checks the
// pipeline as it is, and each promise the code does not keep yet has its own config that TLC must
// find violated (scripts/tlc.ts): a PR merging with its own gate's version unmeasured
// (OwnGatesMeasured), and a hand-back dropping a later intent's gate version (RevertKeepsGates).
// Pipeline.fixed.cfg turns every switch on and must hold every promise. The intent that closes a
// gap changes the code, flips the switch in Pipeline.cfg, moves the promise there and drops its
// strict config; this gate fails until all three agree.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CHECKS } from '../scripts/tlc';

const read = (p: string) => readFileSync(p, 'utf8');

/** A config's CONSTANTS as name -> value, and the names it checks. */
function config(cfg: string) {
	const text = read(cfg).replace(/\\\*.*$/gm, '');
	const block = (h: string) =>
		new RegExp(`^${h}\\s*\\n((?:[ \\t]+.+\\n?)+)`, 'm').exec(text)?.[1] ?? '';
	const constants = Object.fromEntries(
		[...block('CONSTANTS').matchAll(/^\s*(\w+)\s*=\s*(.+?)\s*$/gm)].map((m) => [m[1], m[2]])
	);
	const names = `${block('INVARIANTS')}\n${block('PROPERTIES')}`.match(/\w+/g) ?? ([] as string[]);
	return { constants, names };
}

/** The body of one exported function in a source file. */
function body(path: string, fn: string) {
	const src = read(path);
	const start = src.indexOf(`export async function ${fn}(`);
	expect(start).toBeGreaterThanOrEqual(0);
	const end = src.indexOf('\n}\n', start);
	return src.slice(start, end);
}

/** How today's code behaves, read from the code each switch stands for. */
function switches() {
	const define = /name: 'gate\.define'[\s\S]*?\n\t}\),/.exec(read('api/ops/gates.ts'))?.[0] ?? '';
	expect(define).not.toBe('');
	return {
		// gate.define posts the judge check again, as todo changes do (I-166).
		RecheckOnDefine: /recheck/.test(define),
		// open work asks for a pass of the version proposed, not of any version of the gate.
		OpenWorkByVersion: /def_hash/.test(body('api/ops/open-work.ts', 'openWork')),
		// a hand-back compares the gate's current version before it puts the old one back.
		RestoreChains: /\bg\.def_hash\b/.test(body('api/judge.ts', 'restoreGateChanges'))
	};
}

const PROMISES = {
	OwnGatesMeasured: ['RecheckOnDefine', 'OpenWorkByVersion'],
	RevertKeepsGates: ['RestoreChains']
} as const;

const KEPT = [
	'TypeOK',
	'MergedGreen',
	'GatesFollowCode',
	'OnlyGuiltyReverted',
	'NextFromGreenMain',
	'LiveIsGreen',
	'Heals',
	'CatchesUp'
];

test('the pipeline model is checked by TLC: as the code is, each gap found, and with every fix', () => {
	const pipeline = CHECKS.filter((c) => c.spec === 'models/Pipeline.tla');
	const main = pipeline.find((c) => c.cfg === 'models/Pipeline.cfg');
	const fixed = pipeline.find((c) => c.cfg === 'models/Pipeline.fixed.cfg');
	expect(main?.violates).toBeUndefined();
	expect(fixed?.violates).toBeUndefined();
	const fixedCfg = config('models/Pipeline.fixed.cfg');
	for (const s of ['RecheckOnDefine', 'OpenWorkByVersion', 'RestoreChains'])
		expect({ s, v: fixedCfg.constants[s] }).toEqual({ s, v: 'TRUE' });
	expect(fixedCfg.names).toEqual(expect.arrayContaining([...KEPT, ...Object.keys(PROMISES)]));
	expect(config('models/Pipeline.cfg').names).toEqual(expect.arrayContaining(KEPT));
});

test("Pipeline.cfg's switches are the code's, and every promise it cannot check is a strict config", () => {
	const now = switches();
	const cfg = config('models/Pipeline.cfg');
	for (const [s, on] of Object.entries(now))
		expect({ s, v: cfg.constants[s] }).toEqual({ s, v: on ? 'TRUE' : 'FALSE' });
	const strict = CHECKS.filter((c) => c.spec === 'models/Pipeline.tla' && c.violates);
	for (const [promise, needs] of Object.entries(PROMISES)) {
		const kept = needs.every((s) => now[s as keyof typeof now]);
		const found = strict.find((c) => c.violates === promise);
		if (kept) {
			// The code keeps it: the main config checks it and no config expects it broken.
			expect({ promise, checked: cfg.names.includes(promise) }).toEqual({ promise, checked: true });
			expect({ promise, strict: found?.cfg ?? null }).toEqual({ promise, strict: null });
		} else {
			// Not yet: TLC must find the counterexample under today's switches.
			expect({ promise, strict: !!found }).toEqual({ promise, strict: true });
			const s = config(found!.cfg);
			for (const n of needs)
				expect({ cfg: found!.cfg, n, v: s.constants[n] }).toEqual({
					cfg: found!.cfg,
					n,
					v: now[n as keyof typeof now] ? 'TRUE' : 'FALSE'
				});
		}
	}
});
