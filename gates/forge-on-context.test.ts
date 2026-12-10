// I-336: the Forge port is on the op context, and every method on it is required. api code reads
// ctx.forge, built once by contextFor; only api/forge.ts and api/ops/index.ts know getForge. The
// Forge type has no optional method (G-354's optionalPorts count, by its committed measure), and
// fakeForge(overrides) gives tests a whole Forge whose unfaked methods say so when called.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { useBrain } from '../test/helpers/brain';

// A local environment, so api/config.ts has what it reads.
useBrain('forge-on-context');

const tracked = () =>
	spawnSync('git', ['ls-files', 'api'], { encoding: 'utf8' })
		.stdout.split('\n')
		.filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

test('the Forge type has no optional method', () => {
	const run = spawnSync(process.execPath, ['gates/arch/api-context-copies.ts'], {
		encoding: 'utf8'
	});
	expect(run.status).toBe(0);
	const optional = run.stderr
		.split('\n')
		.filter((l) => l.includes(': {'))
		.map(
			(l) =>
				`${l.slice(0, l.indexOf(':'))} ${JSON.parse(l.slice(l.indexOf(': ') + 2)).optionalPorts}`
		)
		.filter((l) => !l.endsWith(' 0'));
	expect(optional).toEqual([]);
});

test('api code reads ctx.forge, never getForge', () => {
	const own = new Set(['api/forge.ts', 'api/ops/index.ts']);
	const callers = tracked().filter(
		(f) => !own.has(f) && /\bgetForge\b/.test(readFileSync(f, 'utf8'))
	);
	expect(callers).toEqual([]);
});

test('contextFor carries the installed forge, or null where none is', async () => {
	const forge = await import('../api/forge');
	const { contextFor } = await import('../api/ops');
	const { systemPrincipal } = await import('../api/principal');
	const who = systemPrincipal('ci', 'CI', true);
	const fake = forge.fakeForge({ title: async () => 'A title (I-1)' });
	forge.setForge(fake);
	try {
		const ctx = contextFor(who);
		expect(await ctx.forge!.title(1)).toBe('A title (I-1)');
	} finally {
		forge.setForge(null);
	}
	expect(contextFor(who).forge).toBeNull();
});

test('fakeForge is a whole Forge; an unfaked method throws its name', async () => {
	const { fakeForge } = await import('../api/forge');
	const fake = fakeForge({});
	const names = Object.keys(fake);
	expect(names.length).toBe(17);
	for (const n of names) expect(typeof (fake as Record<string, unknown>)[n]).toBe('function');
	await expect(fake.compare('a', 'b')).rejects.toThrow('fake_forge: compare');
});
