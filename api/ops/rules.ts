// I-214: the rules every agent session works by, as an op. A claude.ai connector drops the MCP's
// instructions in the desktop app, so a session reads them here, as CLAUDE.md tells it (I-278): the
// same text the MCP sends on connect (api/mcp-brief.ts): the rules, then the shared brain's wake (I-279).
import * as z from 'zod';
import { DEFAULT_PROJECT } from '../brain/briefing';
import { defineOp } from './registry';

export const rulesOps = [
	defineOp({
		name: 'rules.get',
		kind: 'query',
		description:
			"The rules every agent session works by, as Markdown in text: the same text the MCP sends on connect (live's global guidelines in full, the measured gates by a pointer, then the shared brain's wake for project). Read it first when your context holds no '# Maia City' rules, as through a claude.ai connector or in a cloud session.",
		input: z.object({
			project: z
				.string()
				.regex(/^[\w.-]{1,200}$/)
				.optional()
				.describe(
					'The repository whose memory the wake brings (its folder name); maia.city if left out.'
				)
		}),
		run: async (ctx, i) => {
			// Lazily: mcp-brief runs ops through agent-tools, which loads this registry.
			const { connectText } = await import('../mcp-brief');
			return { text: await connectText(ctx, ctx.user, i.project ?? DEFAULT_PROJECT) };
		}
	})
];
