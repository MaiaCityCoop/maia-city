// I-11: the one human step before live. CI opens a release when next passes (state.propose);
// a person signs it with their passkey from the Proposal column; the promotion workflow and
// the live deploy read the signed record (/release/...). Agents never sign.
import { createHash, randomBytes } from 'node:crypto';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import * as z from 'zod';
import { config } from '../config';
import { RELEASE_CHECK_NAME } from '../forge';
import { tx } from './brain-store';
import { send } from './forge-outbox';
import { isLooser } from '../gates';
import { appendTrace, moveIntent } from './intents';
import { defineOp, OpError, type OpContext } from './registry';
import { isQuiet, principlesOf, riskAreas } from './release-review';

const CHALLENGE_MS = 5 * 60_000;
const uuid = z.uuid();

type Release = {
	id: string;
	seq: string;
	next_sha: string;
	intents: string[];
	digest: string;
	state: string;
	nonce: string | null;
	challenge: string | null;
	challenge_user: string | null;
	challenge_expires: string | null;
};

/** What a signature covers: the release, the next commit and each intent with its merge commit. */
async function digestOf(ctx: OpContext, id: string, nextSha: string, intents: string[]) {
	const rows = await ctx.db.query<{ id: string; merge_sha: string | null }>(
		'SELECT id, merge_sha FROM intent WHERE id = ANY($1::uuid[]) ORDER BY id',
		[intents]
	);
	// I-14: the one signature covers the gate changes the intents carry, too.
	const gates = await ctx.db.query(
		`SELECT gate_id, def_hash FROM gate_change
		 WHERE intent_id = ANY($1::uuid[]) AND applied_at IS NOT NULL ORDER BY intent_id, gate_id`,
		[intents]
	);
	const canonical = JSON.stringify({ release: id, next_sha: nextSha, intents: rows, gates });
	return createHash('sha256').update(canonical).digest('hex');
}

/** The WebAuthn challenge for a digest and nonce: SHA-256 over both, base64url. */
export function challengeOf(digest: string, nonce: string) {
	const bytes = Buffer.concat([Buffer.from(digest, 'hex'), Buffer.from(nonce, 'hex')]);
	return createHash('sha256').update(bytes).digest('base64url');
}

/**
 * Opens the release for a green next commit: every intent in Proposal, an older unsigned
 * release replaced. Called by state.propose (CI) after it moved the tested intents.
 */
export async function openRelease(ctx: OpContext, nextSha: string) {
	const intents = (
		await ctx.db.query<{ id: string }>(
			`SELECT id FROM intent WHERE state = 'proposal' ORDER BY seq`
		)
	).map((r) => r.id);
	if (!intents.length) return null;
	await ctx.db.query(`UPDATE release SET state = 'superseded' WHERE state = 'pending'`);
	const id = crypto.randomUUID();
	await ctx.db.query(
		'INSERT INTO release (id, next_sha, intents, digest) VALUES ($1, $2, $3, $4)',
		[id, nextSha, intents, await digestOf(ctx, id, nextSha, intents)]
	);
	return id;
}

/** I-181: every column of a release row, named (no SELECT *). */
const RELEASE_ROW =
	'id, seq, next_sha, intents, digest, state, nonce, challenge, challenge_user, challenge_expires, signed_by, signer_name, credential_id, assertion, signed_at, created_at';

async function pendingRelease(ctx: OpContext, id: string) {
	const [r] = await ctx.db.query<Release>(
		`SELECT ${RELEASE_ROW} FROM release WHERE id = $1 AND state = 'pending'`,
		[id]
	);
	if (!r) throw new OpError(404, 'no_pending_release');
	return r;
}

async function passkeysOf(ctx: OpContext, userId: string, credential?: string) {
	return ctx.db
		.query<{
			id: string;
			publicKey: string;
			credentialID: string;
			counter: number;
			transports: string | null;
		}>(
			`SELECT id, "publicKey", "credentialID", counter, transports FROM passkey
			 WHERE "userId" = $1 AND ($2::text IS NULL OR "credentialID" = $2)`,
			[userId, credential ?? null]
		)
		.catch(() => {
			throw new OpError(400, 'no_passkeys: this environment holds no passkeys');
		});
}

const STATUS_COLUMNS = `r.id, 'R-' || r.seq AS name, r.next_sha, r.state, r.digest, r.nonce, r.signer_name AS signed_by,
	r.signed_at, r.credential_id, r.assertion,
	(SELECT coalesce(json_agg(json_build_object('id', i.id, 'name', 'I-' || i.seq, 'title', i.title,
	        'merge_sha', i.merge_sha, 'pr_number', i.pr_number, 'gates',
	        (SELECT coalesce(json_agg(json_build_object('name', 'G-' || g.seq, 'title', g.title, 'change',
	                CASE WHEN c.def_hash IS NULL THEN 'retired' WHEN c.prev_state = 'draft' THEN 'new'
	                     ELSE 'changed' END) ORDER BY g.seq), '[]')
	           FROM gate_change c JOIN gate g ON g.id = c.gate_id
	          WHERE c.intent_id = i.id AND c.applied_at IS NOT NULL)) ORDER BY i.seq), '[]')
	   FROM intent i WHERE i.id = ANY(r.intents)) AS intents`;

/** I-272: what each intent carries beyond the signed record, for the person reviewing it. */
const REVIEW_COLUMNS = `i.id, i.goal, i.merge_paths, i.created_at,
	(SELECT coalesce(json_agg(json_build_object('name', 'G-' || g.seq, 'rule', d.rule,
	        'tolerance', d.tolerance, 'prev_rule', p.rule, 'prev_tolerance', p.tolerance) ORDER BY g.seq), '[]')
	   FROM gate_change c JOIN gate g ON g.id = c.gate_id
	   LEFT JOIN gate_def d ON d.gate_id = c.gate_id AND d.def_hash = c.def_hash
	   LEFT JOIN gate_def p ON p.gate_id = c.gate_id AND p.def_hash = c.prev_def_hash
	  WHERE c.intent_id = i.id AND c.applied_at IS NOT NULL) AS rules,
	(SELECT count(*)::int FROM ref r JOIN trace t ON t.id = r.from_id
	  WHERE r.to_id = i.id AND r.rel = 'about' AND t.title LIKE 'Fix round%') AS fix_rounds,
	(SELECT count(*)::int FROM ref r JOIN trace t ON t.id = r.from_id
	  WHERE r.to_id = i.id AND r.rel = 'about' AND t.title LIKE 'Reverted%') AS reverts,
	(SELECT max(t.at) FROM ref r JOIN trace t ON t.id = r.from_id
	  WHERE r.to_id = i.id AND r.rel = 'about' AND t.kind = 'state' AND t.title LIKE '%-> proposal')
	  AS proposed_at`;

type Rules = {
	name: string;
	rule: string | null;
	tolerance: number | null;
	prev_rule: string | null;
	prev_tolerance: number | null;
};
type ReviewRow = {
	id: string;
	goal: string;
	merge_paths: string[] | null;
	created_at: string;
	rules: Rules[];
	fix_rounds: number;
	reverts: number;
	proposed_at: string | null;
};
type Shown = { id: string; gates: { name: string }[] };

/** A retirement, a looser rule or more slack loosens what the gate held. */
function loosens(r: Rules) {
	if (!r.prev_rule) return false;
	if (!r.rule) return true;
	return isLooser(r.rule, r.prev_rule) || Number(r.tolerance) > Number(r.prev_tolerance);
}

/** I-272: each intent with its principles, gate rules, touched areas and numbers. */
async function reviewed(ctx: OpContext, intents: Shown[]) {
	const rows = await ctx.db.query<ReviewRow>(
		`SELECT ${REVIEW_COLUMNS} FROM intent i WHERE i.id = ANY($1::uuid[])`,
		[intents.map((i) => i.id)]
	);
	const by = new Map(rows.map((r) => [r.id, r]));
	return intents.map((i) => {
		const r = by.get(i.id);
		if (!r) return i;
		const rules = new Map(r.rules.map((x) => [x.name, x]));
		const paths = r.merge_paths;
		const proposed = r.proposed_at ? new Date(r.proposed_at).getTime() : Date.now();
		return {
			...i,
			principles: principlesOf(r.goal),
			gates: i.gates.map((g) => {
				const x = rules.get(g.name);
				return {
					...g,
					rule: x?.rule ?? null,
					prev_rule: x?.prev_rule ?? null,
					loosens: !!x && loosens(x)
				};
			}),
			areas: paths ? riskAreas(paths) : null,
			quiet: paths ? isQuiet(paths) : false,
			numbers: {
				fix_rounds: r.fix_rounds,
				reverts: r.reverts,
				idea_to_proposal_s: Math.max(
					0,
					Math.round((proposed - new Date(r.created_at).getTime()) / 1000)
				)
			}
		};
	});
}

/** The signed release for a next commit, for the deploy check and anyone verifying it. */
export async function releaseStatus(ctx: OpContext, sha: string | null) {
	const [r] = await ctx.db.query<Record<string, unknown>>(
		`SELECT ${STATUS_COLUMNS} FROM release r
		 WHERE r.state = 'signed' AND ($1::text IS NULL OR r.next_sha = $1)
		 ORDER BY r.signed_at DESC LIMIT 1`,
		[sha]
	);
	return r ? { signed: true, ...r } : { signed: false, next_sha: sha };
}

/**
 * I-213: posts 'maia release' on the signed next commit, through the App. Live's ruleset requires
 * it, pinned to the App, so nothing reaches live that no person signed: not a promotion PR opened
 * by hand, not a check renamed in a workflow. Returns the commit, or null with no forge.
 */
export async function postReleaseCheck(
	ctx: OpContext,
	r: { seq: string; next_sha: string; digest: string; signer: string }
) {
	// I-249: through the outbox: refused now, it is sent again by the drain, never lost.
	const sent = await send(ctx, {
		kind: 'check',
		check: {
			sha: r.next_sha,
			name: RELEASE_CHECK_NAME,
			conclusion: 'success',
			title: `Signed by ${r.signer} (R-${r.seq})`,
			summary: `Passkey signature over next ${r.next_sha} and the intents it carries; digest ${r.digest}.`
		}
	});
	return sent === 'none' ? null : r.next_sha;
}

/**
 * What follows a signature: each intent's trace and its move to Shipping, the 'maia release' check
 * live requires (I-213), and the dispatch that starts the promotion (I-81).
 */
async function afterSigning(ctx: OpContext, r: Release) {
	for (const intent of r.intents)
		await appendTrace(ctx, {
			about: [intent],
			kind: 'decided',
			title: `Signed for live by ${ctx.user.name} (R-${r.seq})`,
			description: `Passkey signature over next ${r.next_sha.slice(0, 7)} and its ${r.intents.length} intents`,
			summary: `Release R-${r.seq}: next ${r.next_sha}, digest ${r.digest}. It goes live by itself.`
		});
	// I-78: signed, the release to live is running: its intents are Shipping until live serves them.
	const signed = await ctx.db.query<{ id: string }>(
		`SELECT id FROM intent WHERE id = ANY($1::uuid[]) AND state = 'proposal'`,
		[r.intents]
	);
	for (const i of signed)
		await moveIntent(ctx, i.id, 'proposal', 'shipping', `Signed by ${ctx.user.name} (R-${r.seq})`);
	// I-213: the check live requires; release.recheck posts it again if this one is lost.
	await postReleaseCheck(ctx, { ...r, signer: ctx.user.name }).catch((e: Error) =>
		appendTrace(ctx, {
			about: r.intents,
			kind: 'note',
			title: `R-${r.seq}: could not post 'maia release' (${e.message.slice(0, 80)})`,
			description: 'Run release.recheck; live does not merge until the check is there.'
		})
	);
	// I-81: the signature starts the promotion to live; the schedule is only the fallback. I-249:
	// through the outbox, so a refused dispatch is sent again by the drain.
	const sent = await send(ctx, {
		kind: 'dispatch',
		event: 'release-signed',
		payload: { sha: r.next_sha },
		subject: r.next_sha
	});
	if (sent === 'queued')
		await appendTrace(ctx, {
			about: r.intents,
			kind: 'note',
			title: `R-${r.seq}: the promotion's start waits in the outbox`,
			description:
				'GitHub refused it for now; the drain sends it again, and the 5-minute schedule is the fallback.'
		});
}

export const releaseOps = [
	defineOp({
		name: 'release.pending',
		kind: 'query',
		description:
			"The release waiting in Proposal for a passkey signature: its next commit and the intents it carries, each with what the signer reviews (I-272): the goal's First principles, its gate changes with rule, the rule replaced and loosens, the risk areas its merge touched (null: unknown), quiet (tests and gates only) and numbers (fix rounds, reverts, idea to proposal in seconds); null when none.",
		input: z.object({}),
		run: async (ctx) => {
			const [r] = await ctx.db.query<{ intents: Shown[] }>(
				`SELECT ${STATUS_COLUMNS} FROM release r WHERE r.state = 'pending' ORDER BY r.seq DESC LIMIT 1`
			);
			return r ? { ...r, intents: await reviewed(ctx, r.intents) } : null;
		}
	}),
	defineOp({
		name: 'release.recheck',
		kind: 'mutation',
		description:
			"Posts the 'maia release' check again on the newest signed release's next commit (I-213), when the one posted at signing was lost; live's ruleset requires it.",
		input: z.object({}),
		run: async (ctx) => {
			const [r] = await ctx.db.query<{
				seq: string;
				next_sha: string;
				digest: string;
				signer_name: string;
			}>(
				`SELECT seq, next_sha, digest, signer_name FROM release WHERE state = 'signed'
				 ORDER BY signed_at DESC LIMIT 1`
			);
			if (!r) throw new OpError(404, 'no_signed_release');
			const sha = await postReleaseCheck(ctx, { ...r, signer: r.signer_name });
			if (!sha) throw new OpError(400, 'no_forge: only live posts checks');
			return { next_sha: sha, release: `R-${r.seq}` };
		}
	}),
	defineOp({
		name: 'release.challenge',
		kind: 'mutation',
		description:
			"A WebAuthn challenge bound to a pending release, for the signer's own passkeys. People only.",
		input: z.object({ release: uuid }),
		run: async (ctx, { release }) => {
			const r = await pendingRelease(ctx, release);
			const keys = await passkeysOf(ctx, ctx.user.id);
			if (!keys.length) throw new OpError(400, 'no_passkeys');
			const nonce = randomBytes(16).toString('hex');
			const challenge = challengeOf(r.digest, nonce);
			await ctx.db.query(
				`UPDATE release SET nonce = $2, challenge = $3, challenge_user = $4,
				   challenge_expires = now() + make_interval(secs => $5) WHERE id = $1`,
				[r.id, nonce, challenge, ctx.user.id, CHALLENGE_MS / 1000]
			);
			return {
				challenge,
				digest: r.digest,
				nonce,
				rpId: config.rpID,
				timeout: CHALLENGE_MS,
				userVerification: 'required',
				allowCredentials: keys.map((k) => ({
					id: k.credentialID,
					type: 'public-key',
					...(k.transports ? { transports: k.transports.split(',') } : {})
				}))
			};
		}
	}),
	defineOp({
		name: 'release.sign',
		kind: 'mutation',
		description:
			"Signs a pending release with the signer's passkey assertion over its challenge; then it may go live. People only.",
		input: z.object({ release: uuid, response: z.record(z.string(), z.unknown()) }),
		run: async (ctx, { release, response }) => {
			const r = await pendingRelease(ctx, release);
			const live = r.challenge_expires && new Date(r.challenge_expires).getTime() > Date.now();
			if (!r.challenge || r.challenge_user !== ctx.user.id || !live)
				throw new OpError(400, 'no_challenge: ask for a new one');
			const [key] = await passkeysOf(ctx, ctx.user.id, String(response.id ?? ''));
			if (!key) throw new OpError(401, 'not_your_passkey');
			const v = await verifyAuthenticationResponse({
				response: response as never,
				expectedChallenge: r.challenge,
				expectedOrigin: config.passkeyOrigins,
				expectedRPID: config.rpID,
				credential: {
					id: key.credentialID,
					publicKey: new Uint8Array(Buffer.from(key.publicKey, 'base64')),
					counter: key.counter
				},
				requireUserVerification: true
			}).catch((e: Error) => {
				throw new OpError(401, `bad_signature: ${e.message}`);
			});
			if (!v.verified) throw new OpError(401, 'bad_signature');
			// I-244: the passkey counter moves only with the signature; already_signed rolls both back.
			const done = await tx(ctx, async (q) => {
				await q('UPDATE passkey SET counter = $2 WHERE id = $1', [
					key.id,
					v.authenticationInfo.newCounter
				]);
				const [row] = await q<{ signed_at: string }>(
					`UPDATE release SET state = 'signed', challenge = NULL, signed_by = $2, signer_name = $3,
					   credential_id = $4, assertion = $5, signed_at = now()
					 WHERE id = $1 AND state = 'pending' AND challenge = $6 RETURNING signed_at`,
					[
						r.id,
						ctx.user.id,
						ctx.user.name,
						key.credentialID,
						JSON.stringify(response),
						r.challenge
					]
				);
				if (!row) throw new OpError(400, 'already_signed');
				return row;
			});
			await afterSigning(ctx, r);
			return {
				release: r.id,
				next_sha: r.next_sha,
				signed_by: ctx.user.name,
				signed_at: done.signed_at
			};
		}
	})
];
