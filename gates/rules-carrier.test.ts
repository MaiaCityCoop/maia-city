// G (I-278) A local session gets live's rules from CLAUDE.md, with no mod and no hook. The desktop
// app drops a claude.ai connector's MCP instructions (I-214), and until now only the maia mod's
// maiaRules context block carried them there. Claude Code loads the repository's CLAUDE.md in every
// client and again after each compaction, so CLAUDE.md now has the session itself run rules.get
// through the live MCP whenever its context holds no '# Maia City (' rules. This gate proves the
// pieces fit: CLAUDE.md names the op and the heading, rules.get really answers text that opens with
// that heading. I-282: the maia mod that once carried a rules block is deleted.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { User } from '../api/identity';

const agent: User = {
	id: 'u-carrier',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	session: 'mcp-carrier-1'
};
const claude = () => readFileSync('CLAUDE.md', 'utf8');
/** The heading CLAUDE.md tells the session to look for, as CLAUDE.md writes it. */
const marker = () => claude().match(/`(# Maia City \()`/)?.[1] ?? null;

let run: (name: string, input: object) => Promise<any>;
let stop = async () => {};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-carrier-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, agent);
});
afterAll(() => stop());

test('CLAUDE.md has the session read the rules with rules.get when its context holds none', () => {
	const text = claude();
	expect(marker(), 'CLAUDE.md names the rules heading to look for').toBe('# Maia City (');
	expect(text).toMatch(/`rules\.get`/);
	expect(text).toMatch(/`execute`/);
	// It must say when: before any other work, and again after a compaction.
	expect(text).toMatch(/before (any|anything) else/i);
	expect(text).toMatch(/compact/i);
	// The old wording promised the MCP's instructions would arrive; in the desktop app they do not.
	expect(text).not.toMatch(/registered in this project/);
});

test('rules.get really answers text that opens with the heading CLAUDE.md names', async () => {
	const { text } = (await run('rules.get', {})) as { text: string };
	expect(text.startsWith(marker() ?? '<none>')).toBe(true);
	expect(text).toContain('`search` finds operations; `execute` runs them.');
});
