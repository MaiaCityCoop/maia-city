// G (I-300) The local gate check reports only real failures. In I-287's run `bun run gates:changed`
// printed 39 FAIL lines, 36 of them only "workspace copy differs from the locked source", and
// gate.preview answered 118 KB, too large for the session, so the 3 real failures were buried.
// Now gate.preview answers compactly (one row per gate: name, runner, path, rule, what the judge
// holds it to, and short version and source hashes; no titles, ids or sources), and gives the
// planned sources of the gates a session names. gates:changed measures every gate with the source
// the PR will run: the workspace copy when it is that source, else the planned source put in its
// place for the run and the workspace copy put back after. A gate whose planned source it lacks is
// not measured and not failed: the summary names the one call that fetches them. cloud/worker.md
// runs CI's lanes and then this check before every push, and defines an idea before it builds.
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('gates-local');

const b64 = (s: string) => Buffer.from(s).toString('base64');
const hash = (s: string) => bytesToHex(blake3(new TextEncoder().encode(s)));

test('gate.preview is one short row per gate, and gives the planned sources it is asked for', async () => {
	const intent = await run('intent.create', { title: 'Holds the gates' });
	await sql(`UPDATE intent SET state = 'defined' WHERE id = $1`, [intent.id]);
	const made = [];
	for (let i = 0; i < 20; i++) {
		const g = await run('gate.define', {
			intent: intent.id,
			title: `A long title that a preview never needs to carry along, number ${i}`,
			runner: i % 2 ? 'metric' : 'test',
			spec: { path: `gates/compact-${i}.test.ts` },
			rule: i % 2 ? '<= 10' : '== 1',
			strength: 'tested',
			scope: 'referenced',
			source: { base64: b64(`// source ${i}\n${'x'.repeat(2000)}`) }
		});
		made.push(g);
	}
	const preview = await run('gate.preview', { intent: intent.id });
	expect(preview.columns).toEqual([
		'name',
		'runner',
		'path',
		'test',
		'rule',
		'tolerance',
		'baseline',
		'main',
		'def',
		'source'
	]);
	const mine = preview.gates.filter((r: unknown[]) => String(r[2]).startsWith('gates/compact-'));
	expect(mine).toHaveLength(20);
	const text = JSON.stringify(preview);
	expect(text).not.toContain('A long title');
	expect(text).not.toContain(made[0].id);
	// About 290 gates fit in well under 32 KB: no row carries more than 110 bytes here.
	for (const row of mine) expect(JSON.stringify(row).length).toBeLessThanOrEqual(110);
	const first = mine.find((r: unknown[]) => r[2] === 'gates/compact-0.test.ts');
	expect(first.slice(0, 5)).toEqual([
		expect.stringMatching(/^G-\d+$/),
		'test',
		first[2],
		null,
		'== 1'
	]);
	expect(String(made[0].def_hash).startsWith(first[8])).toBe(true);
	expect(hash(`// source 0\n${'x'.repeat(2000)}`).startsWith(first[9])).toBe(true);
	expect(first[9]).toMatch(/^[0-9a-f]{12}$/);

	const asked = await run('gate.preview', { intent: intent.id, sources: [first[0]] });
	expect(asked.gates).toBeUndefined();
	expect(asked.sources[first[0]]).toEqual({
		path: 'gates/compact-0.test.ts',
		base64: b64(`// source 0\n${'x'.repeat(2000)}`)
	});
	await expect(run('gate.preview', { intent: intent.id, sources: ['G-999999'] })).rejects.toThrow(
		/not_planned/
	);
});

test('gates:changed measures with the planned source, fails only real failures, and puts the workspace back', async () => {
	const { checkGates, summary } = await import('../scripts/gates-changed');
	const ws = mkdtempSync(join(tmpdir(), 'gates-local-'));
	try {
		mkdirSync(join(ws, 'scripts'));
		const planned = 'console.log(3)\n';
		const stale = 'console.log(99)\n';
		const red = 'console.log(42)\n';
		writeFileSync(join(ws, 'scripts/differs.ts'), stale);
		writeFileSync(join(ws, 'scripts/red.ts'), red);
		writeFileSync(join(ws, 'scripts/same.ts'), planned);
		const row = (name: string, path: string, source: string) => [
			name,
			'metric',
			path,
			null,
			'<= 5',
			0,
			null,
			null,
			'abcdefabcdef',
			hash(source).slice(0, 12)
		];
		const preview = {
			intent: 'I-1',
			columns: [
				'name',
				'runner',
				'path',
				'test',
				'rule',
				'tolerance',
				'baseline',
				'main',
				'def',
				'source'
			],
			gates: [
				row('G-1', 'scripts/differs.ts', planned),
				row('G-2', 'scripts/red.ts', red),
				row('G-3', 'scripts/same.ts', planned),
				row('G-4', 'scripts/missing.ts', planned)
			]
		};
		// The planned source comes as gate.preview { sources } answers it, here wrapped as the MCP saves it.
		const sources = {
			results: [
				{
					op: 'gate.preview',
					result: {
						intent: 'I-1',
						sources: { 'G-1': { path: 'scripts/differs.ts', base64: b64(planned) } }
					}
				}
			]
		};
		const results = await checkGates(ws, [preview, sources]);
		const by = Object.fromEntries(results.map((r: any) => [r.name, r]));
		expect(by['G-1']).toMatchObject({ status: 'pass', value: 3, planned: true });
		expect(by['G-2']).toMatchObject({ status: 'fail', value: 42 });
		expect(by['G-3']).toMatchObject({ status: 'pass', value: 3, planned: false });
		expect(by['G-4'].status).toBe('unsourced');
		// The workspace is as it was: the stale copy back, nothing left where no file was.
		expect(readFileSync(join(ws, 'scripts/differs.ts'), 'utf8')).toBe(stale);
		expect(existsSync(join(ws, 'scripts/missing.ts'))).toBe(false);

		const lines = summary(results, 'I-1');
		const fails = lines.filter((l: string) => l.startsWith('FAIL'));
		expect(fails).toHaveLength(1);
		expect(fails[0]).toContain('G-2');
		expect(lines.join('\n')).not.toMatch(/workspace copy differs/);
		expect(lines.join('\n')).toContain('gate.preview { intent: "I-1", sources: ["G-4"] }');
		expect(lines.at(-1)).toMatch(/2 passed, 1 failed: G-2, 1 not measured/);
	} finally {
		rmSync(ws, { recursive: true, force: true });
	}
});

test('a worker runs the lanes and then the gate check before every push', () => {
	const worker = readFileSync('cloud/worker.md', 'utf8');
	const build = worker.slice(worker.indexOf('5. Build it'), worker.indexOf('6. Run'));
	expect(build.indexOf('`bun run ci:lanes`')).toBeGreaterThan(-1);
	expect(build.indexOf('bun run gates:changed')).toBeGreaterThan(
		build.indexOf('`bun run ci:lanes`')
	);
	expect(build).toContain('sources');
	expect(build).not.toMatch(/unknown_op/);
	// Defined before built: the board shows the intent as defined while its code is written.
	const define = worker.slice(worker.indexOf('4. If the trace'), worker.indexOf('5. Build it'));
	expect(define).toMatch(/define it first, before you write\s+any code/);
	// Every place that runs the lanes before a push (a new draft, a fix round) runs the gate check next.
	const lanes = [...worker.matchAll(/bun run ci:lanes/g)].map((m) => m.index);
	expect(lanes.length).toBeGreaterThan(1);
	for (const at of lanes) expect(worker.slice(at, at + 400)).toContain('bun run gates:changed');
});
