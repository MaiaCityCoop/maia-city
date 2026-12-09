// I-199: the Neon half of the adapter contract runs whole. The measure finds a skipped contract test
// and a CONTRACT_TARGET=neon step without the object-storage keys on a throwaway tree, and passes
// the shape the deploy job uses.
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const measure = (cwd = ROOT) => {
	const r = Bun.spawnSync(['bun', join(ROOT, 'gates/arch/neon-contract-gaps.ts')], { cwd });
	return { count: Number(r.stdout.toString().trim()), log: r.stderr.toString() };
};
const on = (files: Record<string, string>) => {
	const dir = mkdtempSync(join(tmpdir(), 'i199-'));
	try {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		return measure(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};
const step = (run: string) =>
	['jobs:', '  deploy:', '    steps:', '      - name: Adapter contract against Neon', run].join(
		'\n'
	);

test('a skipped contract test and a step without the storage keys are found', () => {
	const r = on({
		'test/contract.test.ts':
			// the skipped contract test the measure must find (I-199)
			"test.skipIf(!process.env.KEY)('files', () => {});\ntest('db', () => {});",
		'.github/workflows/deploy.yml': step(
			'        run: CONTRACT_TARGET=neon bun --env-file=.env.deploy test test/contract.test.ts'
		)
	});
	expect(r.count).toBe(2);
	expect(r.log).toContain('test/contract.test.ts:1');
	expect(r.log).toContain('.github/workflows/deploy.yml:5');
});

test('the keys pulled for the step and loaded by it pass, across a line continuation', () => {
	const r = on({
		'test/contract.test.ts': "test('files', () => {});",
		'.github/workflows/deploy.yml': step(
			[
				'        run: |',
				'          bunx neon@latest env pull --branch next \\',
				'            --services object-storage --file .env.storage',
				'          CONTRACT_TARGET=neon bun --env-file=.env.deploy --env-file=.env.storage test x'
			].join('\n')
		)
	});
	expect(r.count).toBe(0);
});

test('keys pulled but not loaded still count', () => {
	const r = on({
		'.github/workflows/deploy.yml': step(
			[
				'        run: |',
				'          neon env pull --services object-storage --file .env.storage',
				'          CONTRACT_TARGET=neon bun --env-file=.env.deploy test x'
			].join('\n')
		)
	});
	expect(r.count).toBe(1);
});

test('this repository runs the whole contract on Neon', () => expect(measure().count).toBe(0));
