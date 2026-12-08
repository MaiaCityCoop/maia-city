// G (I-113) The memory map. brain.graph hands the view every memory that is not archived (first
// words only, never the whole text) and the links between them, and writes nothing. The map lays
// them out the same way every time, linked memories close together; regions are found by their
// ties and named by their most telling word; size follows strength, brightness follows reach and a
// recall leaves warmth that halves every 6 hours; the camera turns and zooms and a click picks the
// nearest memory. The map is fetched only when opened, reads only brain.graph and takes no input.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { ada, useBrain } from '../test/helpers/brain';
import * as g from '../src/lib/brain-graph';

const { run, sql } = useBrain('graph');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };

const node = (id: string, words: string, extra: Partial<g.GNode> = {}): g.GNode => ({
	id,
	kind: 'semantic',
	state: 'active',
	standing: false,
	lesson: false,
	strength: 0.5,
	stability: 0.5,
	accessibility: 0.5,
	last_accessed: null,
	words,
	...extra
});
const link = (s: string, t: string, w = 1): g.GLink => ({ s, t, relation: 'supports', w });

test('brain.graph gives memories and their links, first words only, and changes nothing', async () => {
	const long = 'Ship small steps and keep each change small enough to read in one sitting, always.';
	const a = (await run('brain.capture', { text: long })).memory;
	// I-112: no words shared with a, so capture does not link them before the test does.
	const b = (await run('brain.capture', { text: 'Tiny increments land quicker' })).memory;
	const gone = (await run('brain.capture', { text: 'A forgotten slip' })).memory;
	await sql(
		`INSERT INTO brain_link (source_id, target_id, relation, strength, formed_by)
		 VALUES ($1, $2, 'supports', 0.9, 'encoding'), ($1, $3, 'supports', 0.9, 'encoding')`,
		[a, b, gone]
	);
	await run('brain.forget', { id: gone });
	await sql('DELETE FROM brain_lived_day');
	const before = await sql('SELECT id, access_count, state FROM brain_memory ORDER BY id');
	const { nodes, links } = await run('brain.graph', {}, person);
	expect(nodes.map((n: g.GNode) => n.id).sort()).toEqual([a, b].sort());
	expect(nodes.find((n: g.GNode) => n.id === a).words).toBe(long.slice(0, 60));
	expect(nodes[0]).not.toHaveProperty('content');
	expect(links).toEqual([{ s: a, t: b, relation: 'supports', w: 0.9 }]);
	expect(await sql('SELECT id, access_count, state FROM brain_memory ORDER BY id')).toEqual(before);
	expect(await sql('SELECT * FROM brain_lived_day')).toEqual([]);
});

const nodes = [
	...['a1', 'a2', 'a3', 'a4'].map((id) => node(id, `garden soil compost ${id}`)),
	...['b1', 'b2', 'b3', 'b4'].map((id) => node(id, `release train merge ${id}`))
];
const links = [
	link('a1', 'a2'),
	link('a2', 'a3'),
	link('a3', 'a4'),
	link('a4', 'a1'),
	link('b1', 'b2'),
	link('b2', 'b3'),
	link('b3', 'b4'),
	link('b4', 'b1')
];

test('the layout is the same every time, finite, and keeps linked memories close', () => {
	const p = g.layout(nodes, links);
	expect(g.layout(nodes, links)).toEqual(p);
	for (const q of p) expect(Math.hypot(...q)).toBeLessThanOrEqual(1 + 1e-9);
	const d = (i: number, j: number) => Math.hypot(...p[i].map((x, k) => x - p[j][k]));
	const linked = g.edges(nodes, links).map(([a, b]) => d(a, b));
	const apart = [0, 1, 2, 3].flatMap((i) => [4, 5, 6, 7].map((j) => d(i, j)));
	const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
	expect(mean(linked)).toBeLessThan(mean(apart));
});

test('regions follow the ties and are named by their most telling word', () => {
	const label = g.clusters(nodes, links);
	expect(new Set(label.slice(0, 4)).size).toBe(1);
	expect(new Set(label.slice(4)).size).toBe(1);
	expect(label[0]).not.toBe(label[4]);
	const names = g.regions(nodes, label, g.layout(nodes, links)).map((r) => r.name);
	expect(names.sort()).toEqual(['compost', 'merge']);
});

test('size follows strength, brightness follows reach, warmth halves every 6 hours', () => {
	expect(g.radius(node('x', '', { strength: 0.9 }))).toBeGreaterThan(
		g.radius(node('y', '', { strength: 0.1 }))
	);
	expect(g.brightness(node('x', '', { accessibility: 0.9 }))).toBeGreaterThan(
		g.brightness(node('y', '', { accessibility: 0.1 }))
	);
	expect(g.brightness(node('z', '', { state: 'dormant', accessibility: 0.9 }))).toBeLessThan(0.2);
	const now = Date.parse('2026-12-08T12:00:00Z');
	expect(g.warmth(node('w', '', { last_accessed: '2026-12-08T06:00:00Z' }), now)).toBeCloseTo(0.5);
	expect(g.warmth(node('v', ''), now)).toBe(0);
});

test('the camera turns and zooms within bounds, and a click picks the nearest memory', () => {
	const c = g.project([0, 0, 0], g.HOME, 400, 300)!;
	expect([c[0], c[1]]).toEqual([200, 150]);
	expect(g.turn(g.HOME, 0, 10_000).pitch).toBe(1.2);
	expect(g.zoomBy(g.HOME, 100).zoom).toBe(4);
	expect(g.pick([[10, 10, 1], null, [50, 50, 1]], 48, 47)).toBe(2);
	expect(g.pick([[10, 10, 1]], 200, 200)).toBe(-1);
});

test('the map is fetched only when opened, reads only brain.graph and takes no input', () => {
	const view = readFileSync('src/lib/BrainView.svelte', 'utf8');
	expect(view).toMatch(/import\('\.\/BrainGraph\.svelte'\)/);
	expect(view).not.toMatch(/import \w+ from '\.\/BrainGraph\.svelte'/);
	const map = readFileSync('src/lib/BrainGraph.svelte', 'utf8');
	expect([...map.matchAll(/op<[^>]*>\(\s*'([a-z_.]+)'/g)].map((m) => m[1])).toEqual([
		'brain.graph'
	]);
	expect(map).not.toMatch(/<(input|textarea|select)\b|contenteditable/);
	expect(map).toMatch(/canvas \{[^}]*width: 100%/);
});
