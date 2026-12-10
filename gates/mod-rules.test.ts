// G (I-214) Every session reads live's rules and its brief, even through a claude.ai connector.
// 2026-12-09, desktop app: the Maia City connector's MCP instructions (the rules) never reached the
// model (no mcp_instructions_delta for any claude.ai connector), and the mod asked for its wake
// once, before the connector's tools were listed: it found no live server, and the session went
// without rules and brief. I-278: the rules reach a local session through CLAUDE.md and rules.get
// (gates/rules-carrier). I-279: rules.get answers what the MCP sends on connect, the rules and then
// the shared brain's wake, so a session that reads it has its brief too, whenever its connector
// joined. I-282: the maia mod is deleted; nothing waits on it.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';

const agent: User = {
	id: 'u-rules',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	session: 'mcp-rules-1'
};
let run: (name: string, input: object) => Promise<any>;
let build: () => Promise<string>;
let stop = async () => {};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-rules-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, agent);
	const { getAdapters } = await import('../api/adapters');
	const { connectText } = await import('../api/mcp-brief');
	build = () => connectText(getAdapters(), agent, 'maia.city');
});
afterAll(() => stop());

test('rules.get answers the text the MCP sends on connect, guidelines in full', async () => {
	await activeGate(agent, {
		title: 'Seeded guideline',
		description: 'A guideline every session works by.',
		runner: 'review',
		strength: 'guideline',
		scope: 'global',
		spec: { path: 'gates/seeded-guideline.md' },
		rule: '== 1',
		source: {
			base64: Buffer.from('# Seeded guideline\n\n- Ask before merging.\n').toString('base64')
		}
	});
	const { text: rules } = (await run('rules.get', {})) as { text: string };
	expect(rules).toBe(await build());
	expect(rules.startsWith('# Maia City (')).toBe(true);
	expect(rules).toContain('- Ask before merging.');
});

test('a session whose connector joins late gets its brief from rules.get', async () => {
	await run('brain.handoff', {
		project: 'maia.city',
		text: 'Seeded handoff: next, the rules gate.'
	});
	const { text: brief } = (await run('rules.get', {})) as { text: string };
	expect(brief.indexOf('<maia-brain project="maia.city">')).toBeGreaterThan(
		brief.indexOf('# Maia City (')
	);
	expect(brief).toContain('> Seeded handoff: next, the rules gate.');
});
