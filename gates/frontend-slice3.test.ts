// I-328 (I-312 slice 3): the gates, artifacts, brain and release views read through the one data
// layer (src/lib/data.svelte.ts), format through src/lib/format.ts and draw with +layout.svelte's
// tokens and primitives: each of their files is at 0 on G-353's measure
// (gates/arch/frontend-copies.ts), and BrainView polls through query({ every }), not a loop.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const SLICE = [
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
].map((name) => `src/lib/${name}.svelte`);

test("this slice's files are at 0 on G-353's measure", () => {
	const r = spawnSync(process.execPath, ['gates/arch/frontend-copies.ts'], { encoding: 'utf8' });
	expect(r.status).toBe(0);
	const offenders = r.stderr
		.split('\n')
		.filter((l) => SLICE.includes(l.split(':')[0]))
		.map((l) => l.trim());
	expect(offenders).toEqual([]);
});

test('BrainView refreshes through the data layer, not a loop of its own', () => {
	const view = readFileSync('src/lib/BrainView.svelte', 'utf8');
	expect(view).not.toMatch(/\bsetInterval\(|\bsetTimeout\(/);
	expect(view).toMatch(/\bquery\(/);
});
