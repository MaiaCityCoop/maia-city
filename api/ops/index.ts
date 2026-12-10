import * as z from 'zod';
import { authorize, authorizeCi, checkOp, forAgents, listedFor } from '../access';
import { config } from '../config';
import { getAdapters } from '../adapters';
import type { CiClaims } from '../ci';
import type { User } from '../identity';
import { systemPrincipal } from '../principal';
import { billingOps } from './billing';
import { billingSelfOps } from './billing-self';
import { bootOps } from './boot';
import { fencedForAgents, fencedOutside } from '../brain/fence';
import { actorOps } from './actors';
import { actorFlowOps } from './actor-flows';
import { agentBrainOps } from './brain-agent';
import { billingEventOps } from './billing-events';
import { brainJobOps } from './brain-jobs';
import { brainUpkeepOps } from './brain-upkeep';
import { contentPublishOps } from './content-publish';
import { brainViewOps } from './brain-view';
import { ciOps, stateOps } from './ci';
import { duplicateOps } from './duplicates';
import { artifactFromBranchOps } from './artifact-from-branch';
import { gateFromBranchOps } from './gate-from-branch';
import { gateOps } from './gates';
import { previewOps } from './gate-preview';
import { harnessOps } from './harness';
import { claimOps } from './claims';
import { contentOps } from './content';
import { intentOps } from './intents';
import { intentPrOps } from './intent-pr';
import { traceOps } from './trace';
import { identityOps } from './identities';
import { libraryOps } from './library';
import { mailOps } from './mail';
import { mailFlowOps } from './mail-flows';
import { maiaOps } from './maia';
import { memberOps } from './members';
import { onboardingOps } from './onboarding';
import { prOps } from './prs';
import { githubOps } from './github-events';
import { observed } from './observe';
import { OpError, type Emit, type Op, type OpContext } from './registry';
import { releaseOps } from './release';
import { rulesOps } from './rules';
import { storageOps } from './storage';
import { syncOps } from './sync';
import { watchOps } from './watch';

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
		capability: op.capability ?? op.name,
		description: `Old name of ${op.name}, kept for one release: use ${op.name}.`
	};
}

/** Every query and mutation the app and agents can run. */
export const ops: (Op & { capability: string })[] = [
	...bootOps,
	...actorOps,
	...actorFlowOps,
	...billingOps,
	...intentOps,
	...intentPrOps,
	...traceOps,
	...claimOps,
	...gateOps,
	...previewOps,
	...gateFromBranchOps,
	...artifactFromBranchOps,
	...rulesOps,
	...libraryOps,
	...identityOps,
	...maiaOps,
	...memberOps,
	...onboardingOps,
	...storageOps,
	...ciOps,
	...stateOps,
	...releaseOps,
	...prOps,
	...githubOps,
	...syncOps,
	...harnessOps,
	...watchOps,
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
].map((op) => checkOp(fencedOutside(op as Op)));
/** Every op, each with the capability it needs (I-173). */
export const allOps = () => ops;
const byName = new Map(ops.map((op) => [op.name, op]));
/** True for an op that writes: what avenMAIA's replies report as changed (I-55). */
export const isMutation = (name: string) => byName.get(name)?.kind === 'mutation';
/**
 * I-171: checks an op once before a batch (each): it exists and the principal may run it, so a
 * refused op is refused whole and its kind is told only to who may run it. Answers its kind.
 */
export function kindFor(name: string, user: User) {
	const op = byName.get(name);
	if (!op) throw new OpError(404, 'unknown_op');
	authorize(user, op.capability);
	return op.kind;
}

export { OpError };
export type { Emit, Op };

export function contextFor(user: User): OpContext {
	return { ...getAdapters(), user, env: config.env, isAccountSystem: config.isAccountSystem };
}

/**
 * Validate, authorize and run one op. Throws OpError on bad input, a capability not held or missing rows.
 * emit, when given, receives the op's progress events (the stream route, I-33).
 */
export async function runOp(
	name: string,
	rawInput: unknown,
	user: User,
	emit?: Emit
): Promise<unknown> {
	return observed(name, user.agent ? 'agent' : 'person', async () => {
		const op = byName.get(name);
		if (!op) throw new OpError(404, 'unknown_op');
		// I-173: the one check. CI ops are granted to no person, only to runOp's CI twin below.
		authorize(user, op.capability);
		const input = parse(op, rawInput);
		return [input, await op.run({ ...contextFor(user), emit }, input)];
	});
}

/** The gate runner's identity: no account, only what its verified token says. */
const CI_USER = systemPrincipal('ci', 'CI', true);

/** Runs a CI op for a verified GitHub OIDC token (see api/ci.ts). Nothing else may call CI ops. */
export async function runCiOp(name: string, rawInput: unknown, ci: CiClaims): Promise<unknown> {
	return observed(name, 'ci', async () => {
		const op = byName.get(name);
		if (!op) throw new OpError(404, 'unknown_op');
		// I-68, I-133: each runner holds its own ops (api/access/capabilities); none holds another's.
		authorizeCi(ci, op.capability);
		const input = parse(op, rawInput);
		return [input, await op.run({ ...contextFor(CI_USER), ci }, input)];
	});
}

function parse(op: Op, rawInput: unknown) {
	const parsed = op.input.safeParse(rawInput ?? {});
	if (!parsed.success) throw new OpError(400, `bad_input: ${z.prettifyError(parsed.error)}`);
	return parsed.data;
}

/**
 * The catalog an agent searches: the ops it may run (with no agent named, those some agent may),
 * with kinds, descriptions and input JSON schemas.
 */
export function catalog(filter?: string, user?: User) {
	// I-221: each word of the query matches on its own, so one search answers every op it names;
	// ops matching more words come first, and a word found in the name counts above the description.
	const words = (filter ?? '')
		.toLowerCase()
		.split(/[\s,]+/)
		.filter(Boolean);
	const score = (op: (typeof ops)[number]) => {
		const name = op.name.toLowerCase();
		const text = op.description.toLowerCase();
		return words.reduce(
			(s, w) => s + (name === w ? 4 : name.includes(w) ? 2 : text.includes(w) ? 1 : 0),
			0
		);
	};
	return ops
		.filter((op) => (user ? listedFor(user, op.capability) : forAgents(op.capability)))
		.map((op) => ({ op, score: score(op) }))
		.filter((x) => !words.length || x.score > 0)
		.sort((a, b) => b.score - a.score)
		.map(({ op }) => ({
			name: op.name,
			kind: op.kind,
			description: op.description,
			// I-109: as a caller writes it: a field with a default is optional, not required.
			input: z.toJSONSchema(op.input, { io: 'input' })
		}));
}
