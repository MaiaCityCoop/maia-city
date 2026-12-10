// G (I-359) Biome formats the board, intent, gate, artifact and brain views: slice 3 of I-315.
// These Svelte files are in biome.jsonc's includes, Biome's Svelte settings (full HTML support at
// the top level, the formatter settings in a **/*.svelte override, so .html and .svg stay as they
// are) are in place, Prettier ignores them, and `biome ci` passes on them.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const VIEWS = [
	'IntentBoard',
	'StoriesView',
	'StoryPage',
	'IntentDetail',
	'TraceItem',
	'Journey',
	'Flows',
	'flow/Canvas',
	'flow/FlowNode',
	'flow/Inspector',
	'Inbox',
	'Dashboard',
	'GateLibrary',
	'GateRow',
	'GateView',
	'ArtifactAbout',
	'ArtifactChip',
	'ArtifactLibrary',
	'ArtifactView',
	'BrainDetail',
	'BrainGraph',
	'BrainScreens',
	'BrainView',
	'GameScreen',
	'Markdown',
	'SignRelease'
].map((f) => `src/lib/${f}.svelte`);

const config = () => Bun.JSONC.parse(readFileSync('biome.jsonc', 'utf8')) as Record<string, any>;

test('every view of the slice exists', () => {
	expect(VIEWS.filter((f) => !existsSync(f))).toEqual([]);
});

test("the views are in Biome's includes", () => {
	const includes: string[] = config().files?.includes ?? [];
	expect(VIEWS.filter((f) => !includes.includes(f))).toEqual([]);
});

test('Svelte templates are formatted, .html and .svg are not', () => {
	const c = config();
	expect(c.html?.experimentalFullSupportEnabled).toBe(true);
	expect(c.html?.formatter?.enabled).toBe(false);
	const svelte = (c.overrides ?? []).find((o: any) => o.includes?.includes('**/*.svelte'));
	expect(svelte?.html?.formatter).toMatchObject({
		enabled: true,
		indentScriptAndStyle: true,
		selfCloseVoidElements: 'always',
		whitespaceSensitivity: 'css'
	});
});

test('Prettier ignores the views', () => {
	const ignore = readFileSync('.prettierignore', 'utf8')
		.split('\n')
		.map((l) => l.trim());
	expect(VIEWS.filter((f) => !ignore.includes(f))).toEqual([]);
});

test('biome ci passes on the views', () => {
	const bin = 'node_modules/.bin/biome';
	expect(existsSync(bin), 'Biome is not installed').toBe(true);
	const r = spawnSync(bin, ['ci', '--colors=off', ...VIEWS], { encoding: 'utf8' });
	expect(r.status, `${r.stdout}\n${r.stderr}`.slice(-4000)).toBe(0);
});
