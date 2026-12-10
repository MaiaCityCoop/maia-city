// G (I-357, I-358) Biome lints and formats: slices 1 and 2 of I-315. One biome.jsonc holds the house
// style (tabs, width 100, single quotes, no trailing commas), Biome lints every non-Svelte file and
// formats all but .svelte, which Prettier keeps until its slices. `lint` and `format` call Biome
// first, and `biome ci .` passes on the tree; no lint rule is switched off without its reason.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const CONFIG = 'biome.jsonc';
const config = () => Bun.JSONC.parse(readFileSync(CONFIG, 'utf8')) as Record<string, any>;

test('biome.jsonc holds the house style', () => {
	expect(existsSync(CONFIG), `${CONFIG} is missing`).toBe(true);
	const c = config();
	expect(c.formatter?.indentStyle).toBe('tab');
	expect(c.formatter?.lineWidth).toBe(100);
	expect(c.javascript?.formatter?.quoteStyle).toBe('single');
	expect(c.javascript?.formatter?.trailingCommas).toBe('none');
	expect(c.linter?.rules?.preset).toBe('recommended');
});
test('Biome is pinned exactly and lint and format call it first', () => {
	expect(pkg.devDependencies?.['@biomejs/biome']).toMatch(/^\d+\.\d+\.\d+$/);
	expect(pkg.scripts.lint).toMatch(/^biome ci \. && prettier --check \.$/);
	expect(pkg.scripts.format).toMatch(/^biome check --write \. && prettier --write \.$/);
});

test('Prettier keeps only Svelte', () => {
	const ignore = readFileSync('.prettierignore', 'utf8')
		.split('\n')
		.map((l) => l.trim());
	// Everything is ignored, then only .svelte is let back in.
	expect(ignore).toContain('*');
	expect(ignore).toContain('!*.svelte');
	expect(ignore.filter((l) => /^!.*\.\w+$/.test(l))).toEqual(['!*.svelte']);
});

test('Biome formats TypeScript: no override turns its formatter off for .ts', () => {
	const c = config();
	expect(c.formatter?.enabled).not.toBe(false);
	expect(c.javascript?.formatter?.enabled).not.toBe(false);
	const off = (c.overrides ?? []).filter(
		(o: any) =>
			(o.formatter?.enabled === false || o.javascript?.formatter?.enabled === false) &&
			(o.includes ?? []).some((g: string) => /\.ts\b|\*\*\/\*$/.test(g))
	);
	expect(off).toEqual([]);
});

test('every rule switched off says why, in a comment on its line or the line above', () => {
	const lines = readFileSync(CONFIG, 'utf8').split('\n');
	const off = /"(\w+)":\s*(?:"off"|\{\s*"level":\s*"off")/;
	const said = (l: string | undefined) => /\/\/\s*\S/.test(l ?? '');
	const unexplained = lines
		.map((l, i) => ({ l, i }))
		.filter(({ l, i }) => off.test(l) && !said(l) && !said(lines[i - 1]))
		.map(({ l }) => l.trim());
	expect(unexplained).toEqual([]);
});

// The repository's own files: a gate source that lives only on live and that CI writes into the
// workspace for its run is not the tree (I-358).
const tracked = () => {
	const r = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	if (r.status !== 0) return ['.'];
	return r.stdout.split('\0').filter((f) => f && existsSync(f));
};

test('biome ci passes on the tree', () => {
	const bin = 'node_modules/.bin/biome';
	expect(existsSync(bin), 'Biome is not installed').toBe(true);
	const r = spawnSync(bin, ['ci', '--colors=off', '--no-errors-on-unmatched', ...tracked()], {
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024
	});
	expect(r.status, `${r.stdout}\n${r.stderr}`.slice(-4000)).toBe(0);
});
