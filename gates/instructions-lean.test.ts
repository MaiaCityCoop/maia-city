// I-28: agent instructions hold only what earns its context. The ablation showed the measured
// gate lines add nothing (CI enforces them and names a failing gate), so the instructions
// point to them instead of restating each one; guidelines stay in full.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: User) => Promise<any>;
let build: () => Promise<string>;
let stop = async () => {};
const admin: User = { id: 'u-lean', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-instructions-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
	const { getAdapters } = await import('../api/adapters');
	const { buildInstructions } = await import('../api/instructions');
	build = () => buildInstructions(getAdapters(), admin);
});
afterAll(() => stop());

const b64 = (s: string) => Buffer.from(s).toString('base64');
async function globalGate(title: string, runner: 'metric' | 'review', source: string) {
	const g = await runOp(
		'gate.define',
		{
			title,
			description: `${title}: a long description of what this gate counts and why it matters.`,
			runner,
			strength: runner === 'review' ? 'guideline' : 'measured',
			scope: 'global',
			spec: { path: `gates/${title.replace(/\W+/g, '-')}.${runner === 'review' ? 'md' : 'ts'}` },
			rule: runner === 'review' ? '== 1' : '== 0',
			source: { base64: b64(source) }
		},
		admin
	);
	await runOp('gate.activate', { id: g.id, def_hash: g.def_hash }, admin);
}

test('measured gates are pointed to, not restated; guidelines stay in full', async () => {
	const before = (await build()).length;
	for (let i = 0; i < 20; i++)
		await globalGate(`Measured rule ${i}`, 'metric', `console.log(${i})`);
	const after = await build();
	// Twenty more measured gates cost the instructions nothing.
	expect(after.length).toBe(before);
	expect(after).not.toContain('Measured rule 7');
	expect(after).toContain('gate.list');

	await globalGate('Keep it plain', 'review', 'Say what is true; cut the rest.');
	const withGuide = await build();
	expect(withGuide).toContain('Keep it plain');
	expect(withGuide).toContain('Say what is true; cut the rest.');
});

test('the fixed text agents get stays under 1 KB', async () => {
	const fresh = await build();
	const guidelines = fresh.indexOf('## Guidelines');
	const fixed = guidelines === -1 ? fresh : fresh.slice(0, guidelines);
	expect(new TextEncoder().encode(fixed).length).toBeLessThanOrEqual(1024);
});
