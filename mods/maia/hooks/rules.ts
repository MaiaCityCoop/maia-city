// I-214: live's rules for a session whose client drops the MCP's instructions. A claude.ai
// connector does: on 2026-12-09 the desktop app showed none of the Maia City connector's. The text
// is built on live (api/instructions.ts, the same text the MCP sends on connect) and only carried
// here, as rules.get answers it. No claude-code imports: the gates run this under bun test.
import { ask, type BrainExec } from './brain';

/** Read before the first request goes out, so bounded like the wake. */
export const RULES_MS = 3000;

/** Where the mod hands the rules to the model: one context block by this name. */
export const RULES_BLOCK = 'maiaRules';

/** The rules for this session; null while live is away or slow, or serves no rules.get yet. */
export async function rules(exec: BrainExec, ms = RULES_MS): Promise<string | null> {
	const got = await ask<{ text?: unknown }>(exec, { op: 'rules.get' }, ms);
	return typeof got?.text === 'string' && got.text.trim() ? got.text : null;
}
