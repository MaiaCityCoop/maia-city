import * as z from 'zod';
import { config } from '../config';
import { getAdapters } from '../adapters';
import type { User } from '../identity';
import { gateOps } from './gates';
import { intentOps } from './intents';
import { libraryOps } from './library';
import { memberOps } from './members';
import { OpError, type Op, type OpContext } from './registry';
import { storageOps } from './storage';

/** Every query and mutation the app and agents can run. */
export const ops: Op[] = [
	...intentOps,
	...gateOps,
	...libraryOps,
	...memberOps,
	...storageOps
] as Op[];
const byName = new Map(ops.map((op) => [op.name, op]));

export { OpError };
export type { Op };

export function contextFor(user: User): OpContext {
	return { ...getAdapters(), user, env: config.env, isAccountSystem: config.isAccountSystem };
}

/** Validate, authorize and run one op. Throws OpError on bad input, role or missing rows. */
export async function runOp(name: string, rawInput: unknown, user: User): Promise<unknown> {
	const op = byName.get(name);
	if (!op) throw new OpError(404, 'unknown_op');
	if (op.role === 'admin' && user.role !== 'admin') throw new OpError(403, 'forbidden');
	const parsed = op.input.safeParse(rawInput ?? {});
	if (!parsed.success) throw new OpError(400, `bad_input: ${z.prettifyError(parsed.error)}`);
	return op.run(contextFor(user), parsed.data);
}

/** The catalog agents search: names, kinds, roles, descriptions and input JSON schemas. */
export function catalog(filter?: string) {
	const f = filter?.toLowerCase();
	return ops
		.filter((op) => op.mcp !== false)
		.filter((op) => !f || `${op.name} ${op.description}`.toLowerCase().includes(f))
		.map((op) => ({
			name: op.name,
			kind: op.kind,
			role: op.role,
			description: op.description,
			input: z.toJSONSchema(op.input)
		}));
}
