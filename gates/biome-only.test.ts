// G (I-315) Biome is the one formatter and linter. Samuel decided (2026-12-10) to switch: one
// biome.json formats and lints every file, Svelte included, and Prettier, its Svelte plugin, its
// config and every other lint setup (ESLint, Stylelint) are gone. `lint` is `biome ci .`, `format`
// and the golden script format with Biome, and `biome ci .` passes on the tree.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
	scripts: Record<string, string>;
	devDependencies?: Record<string, string>;
	dependencies?: Record<string, string>;
};
const tracked = () =>
	spawnSync('git', ['ls-files'], { encoding: 'utf8' })
		.stdout.split('\n')
		.filter((f) => f && existsSync(f));

const OTHER_TOOL =
	/^(prettier|eslint|stylelint)(-|$)|^@typescript-eslint\/|^@eslint\/|eslint-plugin|eslint-config/;
const OTHER_CONFIG =
	/(^|\/)(\.?prettierrc(\..+)?|prettier\.config\.[cm]?[jt]s|\.prettierignore|\.eslintrc(\..+)?|eslint\.config\.[cm]?[jt]s|\.eslintignore|\.stylelintrc(\..+)?|stylelint\.config\.[cm]?[jt]s)$/;

test('no other formatter or linter is installed or configured', () => {
	const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
	expect(deps.filter((d) => OTHER_TOOL.test(d))).toEqual([]);
	expect(tracked().filter((f) => OTHER_CONFIG.test(f))).toEqual([]);
	expect(
		Object.entries(pkg.scripts).filter(([, s]) => /\b(prettier|eslint|stylelint)\b/.test(s))
	).toEqual([]);
});

test('lint, format and golden run Biome', () => {
	expect(Object.keys(pkg.devDependencies ?? {})).toContain('@biomejs/biome');
	expect(existsSync('biome.json'), 'biome.json is missing').toBe(true);
	expect(pkg.scripts.lint).toBe('biome ci .');
	expect(pkg.scripts.format).toMatch(/^biome (format|check) --write \.$/);
	expect(pkg.scripts.golden).toMatch(/\bbiome (format|check) --write test\/golden\b/);
});

test('Biome covers Svelte and its ignores say why', () => {
	const config = readFileSync('biome.json', 'utf8');
	expect(config, 'biome.json leaves .svelte files out').not.toMatch(/!\*\*\/\*\.svelte/);
	const ignores = tracked()
		.filter((f) => /\.(ts|js|mjs|svelte|css|json)$/.test(f) && f !== 'gates/biome-only.test.ts')
		.filter((f) => /prettier-ignore/.test(readFileSync(f, 'utf8')));
	expect(ignores, 'prettier-ignore comments left').toEqual([]);
});

test('biome ci passes on the tree', () => {
	const r = spawnSync('node_modules/.bin/biome', ['ci', '.', '--colors=off'], { encoding: 'utf8' });
	expect(r.status, `${r.stdout}${r.stderr}`.slice(-4000)).toBe(0);
});
