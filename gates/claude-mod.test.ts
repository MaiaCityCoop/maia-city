// G (I-31) The Claude Code mod ships from this repository: a marketplace lists it, its manifest
// names a hooks module that exists, and the module reaches Maia City only through the maia MCP
// (no raw HTTP, no stored token) for the ops of the claim it keeps. I-217: the mod no longer reads
// the board, records PRs or writes trace notes, so it needs intent.claim and intent.release (read
// from the agent's own calls), intent.heartbeat and intent.inbox; it names the live server's
// execute tool through live.ts.
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { executeTool } from '../mods/maia/hooks/live';

test('the marketplace lists the maia mod with a valid manifest and module', () => {
	const market = JSON.parse(readFileSync('.claude-plugin/marketplace.json', 'utf8'));
	const entry = market.plugins.find((p: { name: string }) => p.name === 'maia');
	expect(entry).toBeTruthy();
	const dir = entry.source.replace(/^\.\//, '');
	const manifest = JSON.parse(readFileSync(`${dir}/.claude-plugin/plugin.json`, 'utf8'));
	expect(manifest.name).toBe('maia');
	const hooks = JSON.parse(readFileSync(`${dir}/hooks/hooks.json`, 'utf8'));
	for (const m of hooks.modules)
		expect(existsSync(`${dir}/hooks/${m.replace(/^\.\//, '')}`)).toBe(true);
	expect(existsSync(`${dir}/README.md`)).toBe(true);
});

test('the mod uses only the maia MCP and the ops of the claim it keeps', () => {
	const src = readFileSync('mods/maia/hooks/register.tsx', 'utf8');
	expect(src).toContain("$.mcp.call(SERVER, 'execute'");
	expect(executeTool('claude_ai_Maia')).toBe('mcp__claude_ai_Maia__execute');
	expect(src).not.toMatch(/\$\.http\.|fetch\(|Authorization|Bearer/);
	for (const op of ['intent.claim', 'intent.heartbeat', 'intent.inbox', 'intent.release'])
		expect(src).toContain(`'${op}'`);
});
