// I-73: a gate is active only once the PR of the intent it was proposed on merges. Tests reach an
// active (or retired) fixture gate the same way: an intent with a PR number, the change proposed
// on it, and the judge's gate.apply for that PR on main. The fixture intent is archived after, so
// it requires nothing a test looks at. Call after startLocal.
import type { Role, User } from '../../api/identity';

let nextPr = 90_000;

/** A test's actor as tests write it: a literal whose role is a plain string. */
export type Actor = Omit<User, 'role' | 'liveRole'> & { role: string; liveRole: string };

const ROLES: readonly string[] = ['admin', 'traveler'] satisfies Role[];

/** The actor as a User; a role that is not one throws, so a typo cannot pass as a traveler. */
export function asUser(a: Actor): User {
	for (const r of [a.role, a.liveRole]) if (!ROLES.includes(r)) throw new Error(`not a role: ${r}`);
	return a as User;
}

async function viaMerge<T>(actor: Actor, propose: (intent: string) => Promise<T>): Promise<T> {
	const user = asUser(actor);
	const ops = await import('../../api/ops');
	const run = (name: string, input: object) => ops.runOp(name, input, user);
	const pr = nextPr++;
	const intent = (await run('intent.create', { title: `Gate fixture #${pr}` })) as { id: string };
	await run('intent.update', { intent: intent.id, pr_number: pr });
	const result = await propose(intent.id);
	const main = { sha: 'f'.repeat(40), ref: 'refs/heads/main', pr: null, event: 'push' as const };
	await ops.runCiOp('gate.apply', { pr }, { ...main, runId: `fixture-${pr}` });
	await run('intent.move', { intent: intent.id, state: 'archived' });
	return result;
}

/** A gate (or, with id, a new version of one) made active through its fixture intent's merge. */
export function activeGate(
	actor: Actor,
	input: Record<string, unknown>
): Promise<{ id: string; def_hash: string }> {
	return viaMerge(actor, async (intent) => {
		const ops = await import('../../api/ops');
		return (await ops.runOp('gate.define', { ...input, intent }, asUser(actor))) as {
			id: string;
			def_hash: string;
		};
	});
}

/** A gate retired through its fixture intent's merge. */
export function retiredGate(actor: Actor, id: string) {
	return viaMerge(actor, async (intent) => {
		const ops = await import('../../api/ops');
		return ops.runOp('gate.retire', { id, intent }, asUser(actor));
	});
}
