// I-375: G-38's measure (gates/arch/duplication.ts) proved on a throwaway tree. It counts an
// 8-line block written twice, in two files or in one, names the copy on stderr, and leaves a
// block that occurs once, short repeats and code outside api/, src/ and scripts/ alone.
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const MEASURE = resolve(import.meta.dir, '../gates/arch/duplication.ts');
const block = (name: string) =>
	Array.from({ length: 8 }, (_, i) => `\tconst ${name}${i} = compute(${i}, 'shared');`).join('\n');
const on = (files: Record<string, string>) => {
	const dir = mkdtempSync(join(tmpdir(), 'i375-'));
	try {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		const r = Bun.spawnSync(['bun', MEASURE], { cwd: dir });
		return { count: Number(r.stdout.toString().trim()), log: r.stderr.toString() };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

test('one block in two files counts the copy once and names it', () => {
	const r = on({
		'api/a.ts': `export function a() {\n${block('v')}\n}\n`,
		'src/lib/b.ts': `export function b() {\n${block('v')}\n}\n`
	});
	expect(r.count).toBe(8);
	expect(r.log).toMatch(/copies (api\/a\.ts|src\/lib\/b\.ts):2/);
});

test('a block repeated in one file counts', () => {
	const r = on({
		'scripts/c.ts': `function c() {\n${block('v')}\n}\nfunction d() {\n${block('v')}\n}\n`
	});
	expect(r.count).toBe(8);
});

test('distinct blocks, 7-line repeats and files outside the scanned folders count 0', () => {
	const seven = block('w').split('\n').slice(0, 7).join('\n');
	const r = on({
		'api/a.ts': `${block('x')}\n${seven}\n`,
		'api/b.ts': `${block('y')}\n${seven}\n`,
		'test/t.ts': block('x'),
		'gates/g.ts': block('x')
	});
	expect(r.count).toBe(0);
	expect(r.log).toBe('');
});
