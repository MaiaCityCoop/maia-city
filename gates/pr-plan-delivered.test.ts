// I-44: a PR runs every gate main will run after it merges: the global gates, the gates of
// delivered intents (merged, testing, proposal, live) and its own intent's gates. So a PR that
// passes cannot turn main red on a delivered intent's gate. Gates of intents still being built
// stay out of every plan but their own PR's.
import { expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';
import { closeWork } from '../test/helpers/close-work';
import { b64, claims, gateDef } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

const admin: User = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const { run, ci } = useLocal('plan', { as: admin });

const pr = (n: number): CiClaims => claims.pr(n, 'a'.repeat(40), { runId: 'r1' });
const main: CiClaims = claims.main('b'.repeat(40), { runId: 'r2' });

/** An intent requiring one fresh active test gate; returns both ids. */
async function intentWithGate(title: string, pr_number: number) {
	const intent = await run('intent.create', { title });
	await run('intent.update', { intent: intent.id, pr_number });
	const gate = await activeGate(
		admin,
		gateDef(`gates/${pr_number}.test.ts`, {
			title: `${title} holds`,
			source: { base64: b64(`// ${title}`) }
		})
	);
	await run('intent.require', { intent: intent.id, gate: gate.id });
	return { intent: intent.id as string, gate: gate.id as string };
}

const ids = async (claims: CiClaims) =>
	((await ci('gate.plan', {}, claims)).gates as { gate_id: string }[]).map((g) => g.gate_id);

test("a PR measures delivered intents' gates as main does, plus its own", async () => {
	const delivered = await intentWithGate('Delivered', 501);
	await run('intent.update', {
		intent: delivered.intent,
		goal: 'Done.\n\n## First principles\nKeep it.',
		research: 'Why.'
	});
	await run('todo.add', { intent: delivered.intent, title: 'Ship it' });
	await closeWork(delivered.intent);
	await run('intent.move', { intent: delivered.intent, state: 'merged' });
	const building = await intentWithGate('Building', 502);
	const other = await intentWithGate('Other idea', 503);

	const onMain = await ids(main);
	expect(onMain).toContain(delivered.gate);
	expect(onMain).not.toContain(building.gate);

	const onPr = await ids(pr(502));
	// Everything main runs after the merge is measured before it.
	for (const id of onMain) expect(onPr).toContain(id);
	expect(onPr).toContain(building.gate);
	// Another intent's unfinished gate is not this PR's business.
	expect(onPr).not.toContain(other.gate);

	// A PR with no intent still runs what main runs.
	expect(await ids(pr(999))).toEqual(onMain);
});
