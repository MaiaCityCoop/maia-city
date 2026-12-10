// I-214: the rules every agent session works by, as an op. A claude.ai connector drops the MCP's
// instructions in the desktop app, so a session reads them here, as CLAUDE.md tells it (I-278): the same
// text the MCP sends on connect (api/instructions.ts).
import * as z from 'zod';
import { buildInstructions } from '../instructions';
import { defineOp } from './registry';

export const rulesOps = [
	defineOp({
		name: 'rules.get',
		kind: 'query',
		description:
			"The rules every agent session works by, as Markdown in text: the same text the MCP sends on connect (live's global guidelines in full, the measured gates by a pointer). Read it first when your context holds no '# Maia City' rules, as through a claude.ai connector or in a cloud session.",
		input: z.object({}),
		run: async (ctx) => ({ text: await buildInstructions(ctx, ctx.user) })
	})
];
