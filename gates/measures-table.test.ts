// I-331 (slice 2 of I-311): every measure in gates/arch lists and reads the repository through
// gates/arch/lib.ts, and the measures of one shape (a pattern that may appear only in its allowed
// files) are rows of one table there, OUTSIDE, run by outside(name). Pins:
//   - no measure git tracks in gates/arch but lib.ts lists files itself (readdirSync, ls-files,
//     new Glob);
//   - each row of OUTSIDE has its gate file, gates/arch/<name>.ts, and that file runs its row and
//     nothing else, so every gate keeps its name and spec.path;
//   - outside() counts a pattern on a code line of a file it reads, and not in an allowed file, a
//     test, a comment line or a file of another kind; a row that counts matches counts each one;
//   - G-352's measure (gates/arch/test-setup-copies.ts) does not count itself.
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const ARCH = join(ROOT, 'gates/arch');
const LIB = join(ARCH, 'lib.ts');

test('no measure in gates/arch lists files itself', () => {
	// Only the files git tracks: the gates workspace also holds sources written from live.
	const tracked = Bun.spawnSync(['git', 'ls-files', 'gates/arch'], { cwd: ROOT })
		.stdout.toString()
		.split('\n')
		.filter((f) => f.endsWith('.ts') && f !== 'gates/arch/lib.ts');
	expect(tracked.length).toBeGreaterThan(40);
	const own = tracked.filter((f) =>
		/readdirSync|ls-files|new Glob/.test(readFileSync(join(ROOT, f), 'utf8'))
	);
	expect(own).toEqual([]);
});

test('each row of OUTSIDE is a gate file that runs only its row', async () => {
	const { OUTSIDE } = await import(LIB);
	const names = Object.keys(OUTSIDE ?? {});
	expect(names.length).toBeGreaterThanOrEqual(10);
	for (const name of names) {
		const code = readFileSync(join(ARCH, `${name}.ts`), 'utf8')
			.split('\n')
			.filter((l) => l.trim() && !l.trim().startsWith('//'));
		expect(code).toEqual(["import { outside } from './lib';", `outside('${name}');`]);
	}
});

const tree = (files: Record<string, string>) => {
	const dir = mkdtempSync(join(tmpdir(), 'i331-'));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	return dir;
};
/** Runs a measure file (copied beside lib.ts into dir) and answers what it printed. */
const measure = (dir: string, name: string) => {
	mkdirSync(join(dir, 'gates/arch'), { recursive: true });
	for (const f of [`${name}.ts`, 'lib.ts'])
		writeFileSync(join(dir, 'gates/arch', f), readFileSync(join(ARCH, f), 'utf8'));
	const r = Bun.spawnSync(['bun', `gates/arch/${name}.ts`], { cwd: dir });
	return { out: r.stdout.toString(), err: r.stderr.toString() };
};

test('outside() counts a pattern on a code line, not where it is allowed, in a test or a comment', () => {
	const dir = tree({
		'api/a.ts': 'const x = process.env.A;\nconst y = process.env.B;',
		'api/config.ts': 'export const a = process.env.A;',
		'api/a.test.ts': 'const x = process.env.A;',
		'api/b.ts': '// process.env.A is read in config\n * process.env.B',
		'api/c.json': '{ "process.env.A": 1 }'
	});
	try {
		const r = measure(dir, 'env-outside-config');
		expect(r.out).toBe('2\n');
		expect(r.err).toContain('api/a.ts:1 reads the environment');
		expect(r.err).toContain('api/a.ts:2 reads the environment');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('a row that counts matches counts each one in the code, not in comments', () => {
	const dir = tree({
		'src/m.ts': "const a = 'gpt-4o'; const b = 'llama-3';\n// 'gpt-5' in a comment",
		'api/config.ts': "export const model = 'gpt-4o';"
	});
	try {
		const r = measure(dir, 'model-names');
		expect(r.out).toBe('2\n');
		expect(r.err).toContain("src/m.ts:1 names a model ('gpt-4o')");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("G-352's measure does not count itself", () => {
	const r = Bun.spawnSync(['bun', join(ARCH, 'test-setup-copies.ts')], { cwd: ROOT });
	expect(r.stderr.toString()).not.toContain('measures listing files themselves');
});
