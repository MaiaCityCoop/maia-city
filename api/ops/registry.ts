import * as z from 'zod';
import type { Adapters } from '../adapters';
import type { User } from '../identity';

export type OpContext = Adapters & { user: User; env: string; isAccountSystem: boolean };

export type Op<I extends z.ZodType = z.ZodType, O = unknown> = {
	name: string;
	kind: 'query' | 'mutation';
	description: string;
	/** Minimum role in this environment. */
	role: 'traveler' | 'admin';
	/** Offered to agents through MCP (false for browser-only plumbing). */
	mcp?: boolean;
	input: I;
	run: (ctx: OpContext, input: z.output<I>) => Promise<O>;
};

export const defineOp = <I extends z.ZodType, O>(op: Op<I, O>) => op;

export class OpError extends Error {
	constructor(
		public status: 400 | 403 | 404,
		public code: string
	) {
		super(code);
	}
}
