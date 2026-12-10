// G (I-399) Fail closed: on live, a write to an adapter live cannot reach is an error with a trace,
// never dropped. Before, the outbox left such a write out ('none') wherever reachable() was false,
// so live silently lost it (the github adapter without the App's key, claude-tasks without a fire
// token, evals without the AI key), and Zernio had no reach at all (the fake stood in). Now:
//   - send and sendAll on live throw adapter_unreachable, naming the adapter and what it needs, and
//     a trace record (subject outbox:<adapter>, outcome fail) says so; nothing is queued;
//   - an actor step whose effect live cannot send fails (it waits and is tried again) and its step
//     record carries the error; enqueue on live refuses too, so no path drops;
//   - Zernio without its key cannot be reached on live;
//   - off live (tests, next, local) such a write is still only left out.
import { afterEach, expect, test } from 'bun:test';
import { useLocal } from '../test/helpers/local';

const { sql, ctx } = useLocal('gate-outbox-fails-closed');

const engine = () => import('../api/ops/forge-outbox');
const check = { kind: 'check' as const, check: { sha: 'a'.repeat(40), name: 'fails closed' } };

/** Runs fn as if this local were live. */
async function onLive<T>(fn: () => Promise<T>): Promise<T> {
	const { config } = await import('../api/config');
	const was = config.env;
	config.env = 'live';
	try {
		return await fn();
	} finally {
		config.env = was;
	}
}

afterEach(async () => {
	(await import('../api/forge')).setForge(null);
	(await import('../api/zernio')).setPublisher(null);
});

test('on live, a write to an unreachable adapter is an error and a trace, not dropped', async () => {
	const { send } = await engine();
	(await import('../api/forge')).setForge(null);
	await expect(onLive(() => send(ctx, check as never))).rejects.toThrow(
		/adapter_unreachable: github needs the GitHub App's id and key/
	);
	const traces = await sql(
		`SELECT title, description, outcome FROM trace WHERE subject = 'outbox:github'`
	);
	expect(traces).toEqual([
		{
			title: 'A write to github was refused: live cannot reach it',
			description: "check: github needs the GitHub App's id and key.",
			outcome: 'fail'
		}
	]);
	expect(await sql(`SELECT 1 FROM forge_outbox WHERE kind = 'check'`)).toEqual([]);
});

test('sendAll and enqueue on live refuse too', async () => {
	const { sendAll, enqueue } = await engine();
	await expect(onLive(() => sendAll(ctx, [check as never]))).rejects.toThrow(/adapter_unreachable/);
	await expect(
		onLive(() => enqueue(ctx, (q, p) => ctx.db.query(q, p), [{ write: check as never }]))
	).rejects.toThrow(/adapter_unreachable: github/);
});

test('on live, an actor step whose effect cannot be sent fails and says why', async () => {
	const { failClosed } = await engine();
	const ok = { outcome: 'ok' as const, effects: [{ write: check as never }] };
	expect(await onLive(() => failClosed(ctx, ok))).toEqual({
		outcome: 'failed',
		error: "adapter_unreachable: github needs the GitHub App's id and key"
	});
	expect(await failClosed(ctx, ok)).toBe(ok);
});

test('Zernio without its key cannot be reached on live; off live the fake can', async () => {
	const { zernioReachable, setPublisher } = await import('../api/zernio');
	setPublisher(null);
	expect(zernioReachable()).toBe(true);
	expect(await onLive(async () => zernioReachable())).toBe(false);
});

test('off live, an unreachable write is still only left out', async () => {
	const { send } = await engine();
	expect(await send(ctx, check as never)).toBe('none');
});
