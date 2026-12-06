// G-3 def_hash is stable and covers the source. A gate source: stored on live by hash.
import { expect, test } from 'bun:test';
import { canonical, defHash } from '../api/gates/def-hash';

const base = {
	runner: 'test',
	spec: { path: 'gates/x.test.ts', name: 'a' },
	rule: '== 1',
	tolerance: 0,
	source_hash: 'a'.repeat(64)
};

test('the same definition always has the same hash, whatever the key order', () => {
	const shuffled = {
		source_hash: base.source_hash,
		tolerance: 0,
		spec: { name: 'a', path: 'gates/x.test.ts' },
		rule: '== 1',
		runner: 'test'
	};
	expect(defHash(shuffled)).toBe(defHash(base));
	expect(defHash(base)).toMatch(/^[0-9a-f]{64}$/);
	expect(canonical({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
});

test('every field of the definition changes the hash', () => {
	const h = defHash(base);
	expect(defHash({ ...base, runner: 'metric' })).not.toBe(h);
	expect(defHash({ ...base, spec: { path: 'gates/y.test.ts' } })).not.toBe(h);
	expect(defHash({ ...base, rule: '>= 1' })).not.toBe(h);
	expect(defHash({ ...base, tolerance: 0.05 })).not.toBe(h);
	expect(defHash({ ...base, source_hash: 'b'.repeat(64) })).not.toBe(h);
});
