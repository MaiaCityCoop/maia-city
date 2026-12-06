import * as z from 'zod';
import type { Adapters } from '../adapters';
import type { CiClaims } from '../ci';
import type { User } from '../identity';

export type OpContext = Adapters & {
	user: User;
	env: string;
	isAccountSystem: boolean;
	/** Set only for ops called by CI with a verified GitHub OIDC token. */
	ci?: CiClaims;
};

export type Op<I extends z.ZodType = z.ZodType, O = unknown> = {
	name: string;
	kind: 'query' | 'mutation';
	description: string;
	/** Minimum role in this environment; 'ci' ops are only for the gate runner (GitHub OIDC). */
	role: 'traveler' | 'admin' | 'ci';
	/** Offered to agents through MCP (false for browser-only plumbing). */
	mcp?: boolean;
	input: I;
	run: (ctx: OpContext, input: z.output<I>) => Promise<O>;
};

export const defineOp = <I extends z.ZodType, O>(op: Op<I, O>) => op;

export class OpError extends Error {
	constructor(
		public status: 400 | 401 | 403 | 404,
		public code: string
	) {
		super(code);
	}
}
