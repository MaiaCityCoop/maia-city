// I-207: property tests for the pure kernels that decide merges and access. Each property is
// checked on many generated cases from a seeded generator (MAIA_SEED, 1 by default), so a run is
// the same everywhere and a failure names the seed and the case. No dependency: a 32-bit
// mulberry generator is enough to explore these small input spaces.
import { describe, expect, test } from 'bun:test';
import capabilitiesJson from '../api/access/capabilities.json';
import groupsJson from '../api/access/groups.json';
import { effective, may, roleGroups } from '../api/access';
import { canonical, defHash } from '../api/gates/def-hash';
import { compare, isLooser, judgeValue, limitFor, parseRule, type Op } from '../api/gates/rule';
import type { User } from '../api/identity';

const SEED = Number(process.env.MAIA_SEED ?? 1);
const RUNS = 2000;
function rng(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
/** Runs a property on RUNS cases; a failure names the seed and the case. */
function forAll<T>(gen: (r: () => number) => T, prop: (x: T) => void) {
	const r = rng(SEED);
	for (let i = 0; i < RUNS; i++) {
		const x = gen(r);
		try {
			prop(x);
		} catch (e) {
			throw new Error(`MAIA_SEED=${SEED} case ${i}: ${JSON.stringify(x)}\n${(e as Error).message}`);
		}
	}
}

const OPS: Op[] = ['<=', '<', '>=', '>', '=='];
const rule = (r: () => number) => `${pick(r, OPS)} ${int(r, -3, 3)}`;
/** Every value that can tell two rules with these targets apart: each target, and between. */
const probes = (...rules: string[]) => {
	const ts = rules.map((x) => parseRule(x).target);
	return [-1e9, 1e9, ...ts.flatMap((t) => [t - 0.5, t, t + 0.5])];
};
const accepts = (rule: string, v: number) => {
	const { op, target } = parseRule(rule);
	return compare(v, op, target);
};

describe('the gate rule (api/gates/rule.ts)', () => {
	test('parseRule reads back the op and the target it was written with', () =>
		forAll(
			(r) => ({ op: pick(r, OPS), target: int(r, -1000, 1000) / 4 }),
			({ op, target }) => expect(parseRule(`${op} ${target}`)).toEqual({ op, target })
		));

	test('isLooser is true exactly when the new rule accepts a value the old one rejects', () =>
		forAll(
			(r) => ({ prev: rule(r), next: rule(r) }),
			({ prev, next }) => {
				const witness = probes(prev, next).some((v) => accepts(next, v) && !accepts(prev, v));
				expect(isLooser(next, prev)).toBe(witness);
			}
		));

	test('a rule is never looser than itself, and tightening twice stays tighter', () =>
		forAll(
			(r) => [rule(r), rule(r), rule(r)] as const,
			([a, b, c]) => {
				expect(isLooser(a, a)).toBe(false);
				if (!isLooser(b, a) && !isLooser(c, b)) expect(isLooser(c, a)).toBe(false);
			}
		));

	test('the ratchet only tightens: the limit never accepts what the rule rejects', () =>
		forAll(
			(r) => ({ rule: rule(r), baseline: r() < 0.2 ? null : int(r, -5, 5), v: int(r, -6, 6) }),
			({ rule: x, baseline, v }) => {
				const { op, target } = parseRule(x);
				const limit = limitFor({ op, target }, baseline);
				if (compare(v, op, limit)) expect(compare(v, op, target)).toBe(true);
			}
		));

	test('a value that passes against its own baseline passes judgeValue', () =>
		forAll(
			(r) => ({ rule: rule(r), v: int(r, -5, 5) }),
			({ rule: x, v }) => {
				if (accepts(x, v)) expect(judgeValue(x, v, v).pass).toBe(true);
				expect(judgeValue(x, Number.NaN, null).pass).toBe(false);
			}
		));
});

describe('the gate definition hash (api/gates/def-hash.ts)', () => {
	const def = (r: () => number) => ({
		runner: pick(r, ['test', 'metric', 'proof']),
		spec: { path: `gates/${int(r, 0, 9)}.ts`, ...(r() < 0.5 ? { name: `n${int(r, 0, 9)}` } : {}) },
		rule: rule(r),
		tolerance: pick(r, [0, 0.05, 0.1]),
		source_hash: int(r, 0, 9).toString(16).repeat(64)
	});
	test('the order of keys does not change the hash', () =>
		forAll(def, (d) => {
			const shuffled = Object.fromEntries(Object.entries(d).reverse()) as typeof d;
			shuffled.spec = Object.fromEntries(Object.entries(d.spec).reverse()) as typeof d.spec;
			expect(defHash(shuffled)).toBe(defHash(d));
			expect(canonical(shuffled)).toBe(canonical(d));
		}));
	test('any change to a field changes the hash', () =>
		forAll(def, (d) => {
			const h = defHash(d);
			expect(defHash({ ...d, rule: `${d.rule}1` })).not.toBe(h);
			expect(defHash({ ...d, tolerance: d.tolerance + 0.01 })).not.toBe(h);
			expect(defHash({ ...d, spec: { ...d.spec, path: `${d.spec.path}x` } })).not.toBe(h);
			expect(
				defHash({
					...d,
					source_hash: 'f'.repeat(64) === d.source_hash ? '0'.repeat(64) : 'f'.repeat(64)
				})
			).not.toBe(h);
		}));
});

describe('access (api/access)', () => {
	const caps = Object.keys(capabilitiesJson.capabilities);
	const spec = capabilitiesJson.capabilities as Record<string, { humanOnly?: boolean }>;
	const groups = groupsJson.groups as Record<string, { grants: string[]; includes?: string[] }>;
	const roles = [...Object.keys(groupsJson.roles), 'nobody', null];
	const clients = [...Object.keys(groupsJson.clients), 'Claude Code', null];
	const user = (r: () => number): User =>
		({
			id: 'u',
			name: 'u',
			role: pick(r, roles),
			liveRole: null,
			agent: r() < 0.5,
			client: pick(r, clients)
		}) as unknown as User;
	const cap = (r: () => number) => (r() < 0.1 ? `undeclared.${int(r, 0, 9)}` : pick(r, caps));

	test('deny by default: what nobody declared is refused to everyone', () =>
		forAll(user, (u) => expect(may(u, 'nobody.declared.this')).toBe(false)));

	test('a principal with no known role holds nothing', () =>
		forAll(
			(r) => ({ ...user(r), role: pick(r, ['nobody', null]), agent: false }) as unknown as User,
			(u) => expect(caps.some((c) => may(u, c))).toBe(false)
		));

	test("an agent never holds more than its person's groups grant, and never what is human-only", () =>
		forAll(
			(r) => ({ u: user(r), c: cap(r) }),
			({ u, c }) => {
				if (!u.agent || !may(u, c)) return;
				expect(spec[c]?.humanOnly ?? false).toBe(false);
				expect(roleGroups(u.role).some((g) => effective(g).has(c))).toBe(true);
			}
		));

	test('what is allowed is granted by a group the principal is in', () =>
		forAll(
			(r) => ({ u: { ...user(r), agent: false, client: null } as unknown as User, c: cap(r) }),
			({ u, c }) => {
				if (may(u, c)) expect(roleGroups(u.role).some((g) => effective(g).has(c))).toBe(true);
			}
		));

	test('a group holds its grants and everything its includes hold, and nothing undeclared', () => {
		for (const [name, g] of Object.entries(groups)) {
			const all = effective(name);
			for (const c of g.grants) expect(all.has(c)).toBe(true);
			for (const i of g.includes ?? []) for (const c of effective(i)) expect(all.has(c)).toBe(true);
			for (const c of all) expect(caps).toContain(c);
		}
	});
});
