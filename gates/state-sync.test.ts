// G-22 (I-10) State sync is bookkeeping, not a gate: when live does not serve a state op
// yet (a new op deployed after the runner on main), the runner warns and moves on. Any
// other failure still fails the run.
import { expect, test } from 'bun:test';

test('a state op live does not serve yet is skipped with a warning', async () => {
	const { OpCallError, tolerant } = await import('../scripts/state-sync');
	const logs: string[] = [];
	const log = console.log;
	console.log = (...a: unknown[]) => logs.push(a.join(' '));
	try {
		const r = await tolerant('state.merged', async () => {
			throw new OpCallError('state.merged', 404, 'unknown_op');
		});
		expect(r).toBeNull();
	} finally {
		console.log = log;
	}
	expect(logs.join('\n')).toContain('::warning::');
	expect(logs.join('\n')).toContain('state.merged');
});

test('results pass through and every other failure still throws', async () => {
	const { OpCallError, tolerant } = await import('../scripts/state-sync');
	expect(await tolerant('state.advance', async () => ({ moved: ['I-1'] }))).toEqual({
		moved: ['I-1']
	});
	for (const [status, code] of [
		[404, 'not_found'],
		[400, 'main_only'],
		[401, 'unauthorized'],
		[500, 'internal']
	] as const)
		await expect(
			tolerant('state.red', async () => {
				throw new OpCallError('state.red', status, code);
			})
		).rejects.toThrow();
	await expect(
		tolerant('state.red', async () => {
			throw new Error('network down');
		})
	).rejects.toThrow('network down');
});
