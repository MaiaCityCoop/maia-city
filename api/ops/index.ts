import * as z from 'zod';
import { config } from '../config';
import { getAdapters } from '../adapters';
import type { CiClaims } from '../ci';
import type { User } from '../identity';
import { billingOps } from './billing';
import { billingSelfOps } from './billing-self';
import { bootOps } from './boot';
import { fencedForAgents } from '../brain/fence';
import { agentBrainOps } from './brain-agent';
import { billingEventOps } from './billing-events';
import { brainJobOps } from './brain-jobs';
import { brainUpkeepOps } from './brain-upkeep';
import { contentPublishOps } from './content-publish';
import { brainViewOps } from './brain-view';
import { CI_WORKFLOW_OPS, ciOps, stateOps } from './ci';
import { duplicateOps } from './duplicates';
import { gateOps } from './gates';
import { harnessOps } from './harness';
import { claimOps } from './claims';
import { contentOps } from './content';
import { intentOps } from './intents';
import { libraryOps } from './library';
import { mailOps } from './mail';
import { mailFlowOps } from './mail-flows';
import { maiaOps } from './maia';
import { memberOps } from './members';
import { onboardingOps } from './onboarding';
import { prOps } from './prs';
import { OpError, type Emit, type Op, type OpContext } from './registry';
import { releaseOps } from './release';
import { storageOps } from './storage';
import { syncOps } from './sync';

/** The stories app's ops (I-126, I-128), named stories.* since I-139. */
const storiesOps = [...contentOps, ...contentPublishOps] as Op[];

/**
 * I-139: the stories ops' old names (content.*), kept for one release so agents that learned them
 * still work; each is the same op, and says which name replaces it.
 */
function oldName(op: Op): Op {
	const name = op.name.replace(/^stories\./, 'content.');
	return {
		...op,
		name,
		description: `Old name of ${op.name}, kept for one release: use ${op.name}.`
	};
}

/** Every query and mutation the app and agents can run. */
export const ops: Op[] = [
	...bootOps,
	...billingOps,
	...intentOps,
	...claimOps,
	...gateOps,
	...libraryOps,
	...maiaOps,
	...memberOps,
	...onboardingOps,
	...storageOps,
	...ciOps,
	...stateOps,
	...releaseOps,
	...prOps,
	...syncOps,
	...harnessOps,
	...duplicateOps,
	...[...agentBrainOps, ...(brainViewOps as Op[])].map(fencedForAgents),
	...brainUpkeepOps,
	...brainJobOps,
	...storiesOps,
	...storiesOps.map(oldName),
	...billingEventOps,
	...billingSelfOps,
	...mailOps,
	...mailFlowOps
] as Op[];
const byName = new Map(ops.map((op) => [op.name, op]));
/** True for an op that writes: what avenMAIA's replies report as changed (I-55). */
export const isMutation = (name: string) => byName.get(name)?.kind === 'mutation';
/** An op's kind, or undefined for a name no op has (I-171: each runs only queries). */
export const kindOf = (name: string) => byName.get(name)?.kind;

export { OpError };
export type { Emit, Op };

export function contextFor(user: User): OpContext {
	return { ...getAdapters(), user, env: config.env, isAccountSystem: config.isAccountSystem };
}

/**
 * Validate, authorize and run one op. Throws OpError on bad input, role or missing rows.
 * emit, when given, receives the op's progress events (the stream route, I-33).
 */
export async function runOp(
	name: string,
	rawInput: unknown,
	user: User,
	emit?: Emit
): Promise<unknown> {
	const op = byName.get(name);
	if (!op) throw new OpError(404, 'unknown_op');
	// CI ops are only reachable through runCiOp, with a verified GitHub OIDC token.
	if (op.role === 'ci') throw new OpError(403, 'forbidden');
	if (op.role === 'admin' && user.role !== 'admin') throw new OpError(403, 'forbidden');
	return op.run({ ...contextFor(user), emit }, parse(op, rawInput));
}

/** The gate runner's identity: no account, only what its verified token says. */
const CI_USER: User = { id: 'ci', name: 'CI', role: 'traveler', liveRole: 'traveler', agent: true };

/** Runs a CI op for a verified GitHub OIDC token (see api/ci.ts). Nothing else may call CI ops. */
export async function runCiOp(name: string, rawInput: unknown, ci: CiClaims): Promise<unknown> {
	const op = byName.get(name);
	if (!op || op.role !== 'ci') throw new OpError(404, 'unknown_op');
	// I-68: CI's own token reports only its pass; the gate runner's never claims one.
	// I-133: each narrow runner has its own ops; the gate runner has none of theirs.
	const narrow = { ci: CI_WORKFLOW_OPS, billing: new Set(['billing.sync', 'billing.backfill']) };
	const theirs = Object.entries(narrow).find(([, names]) => names.has(name))?.[0];
	if (ci.runner !== theirs) throw new OpError(403, 'forbidden');
	return op.run({ ...contextFor(CI_USER), ci }, parse(op, rawInput));
}

function parse(op: Op, rawInput: unknown) {
	const parsed = op.input.safeParse(rawInput ?? {});
	if (!parsed.success) throw new OpError(400, `bad_input: ${z.prettifyError(parsed.error)}`);
	return parsed.data;
}

/** The catalog agents search: names, kinds, roles, descriptions and input JSON schemas. */
export function catalog(filter?: string) {
	const f = filter?.toLowerCase();
	return ops
		.filter((op) => op.mcp !== false && op.role !== 'ci')
		.filter((op) => !f || `${op.name} ${op.description}`.toLowerCase().includes(f))
		.map((op) => ({
			name: op.name,
			kind: op.kind,
			role: op.role,
			description: op.description,
			// I-109: as a caller writes it: a field with a default is optional, not required.
			input: z.toJSONSchema(op.input, { io: 'input' })
		}));
}
