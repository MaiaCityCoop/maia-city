// What the gate runner may call (role 'ci', reached only through runCiOp with a verified
// GitHub OIDC token): which gates to run, their sources by hash, and reports to the judge.
import * as z from 'zod';
import type { CiClaims } from '../ci';
import { BUILDING, LANDING, STATE_IS, UNSIGNED } from '../intent-lifecycle';
import { CHECK_NAME, getForge } from '../forge';
import { applyGateChanges, judgeReport, restoreGateChanges } from '../judge';
import { reuseVerdicts } from './reuse';
import { carryCiPass, recordCiPass } from './ci-pass';
import { send } from './forge-outbox';
import { proposedChanges, withChanges } from './gate-changes';
import { plannedGates, RUNNABLE } from './gates';
import { gatesCarried } from './commit-gates';
import { heldByCommit } from './in-commit';
import { recheckOpen } from './judge-check';
import { appendTrace, linkPrByTitle, moveIntent } from './intents';
import { openWork } from './open-work';
import { openRelease } from './release';
import { defineOp, OpError, type OpContext, one } from './registry';
import { startWorker } from './worker';

type Planned = { gate_id: string; name: string; def_hash: string };

type Plan = {
	commit: string;
	ref: string;
	pr: number | null;
	intent: string | null;
	/** I-241: the PR's proposed gate changes this plan was made from (absent on older plans). */
	proposed?: string[];
	gates: Planned[];
	/**
	 * I-240: on a PR, the main commit its merge commit sits on (first parent); I-353: on a push to
	 * main, the commit's own first parent. null when unknown.
	 */
	base?: string | null;
};

/**
 * The main commit a change sits on, asked of GitHub once per run: a PR's merge commit's first parent
 * (I-240), or a main commit's own first parent (I-353). Other pushes have none.
 */
async function mergeBase(ci: CiClaims): Promise<string | null> {
	const onMain = ci.event === 'push' && ci.ref === 'refs/heads/main';
	if (ci.event !== 'pull_request' && !onMain) return null;
	const c = await getForge()
		?.commit?.(ci.sha)
		// Unreadable: no base, so the baseline judges the change as before.
		.catch(() => null);
	return c?.parents[0] ?? null;
}

/**
 * The PR's intent. I-161: a PR's first run may start before anyone set pr_number on its intent; then
 * the PR's title names it ("... (I-123)") and the plan links the two, so the very first run
 * measures the intent's own proposed gate versions instead of the old ones.
 */
async function intentOfPr(ctx: OpContext, pr: number | null) {
	if (pr == null) return null;
	const byPr = () =>
		ctx.db.query<{ id: string; seq: string }>('SELECT id, seq FROM intent WHERE pr_number = $1', [
			pr
		]);
	const [found] = await byPr();
	if (found) return found;
	// GitHub unreachable: plan as before, without the link, rather than fail the run.
	const forge = getForge();
	const title = await forge
		?.title?.(pr)
		// No title: plan without the link (see above).
		.catch(() => null);
	if (!title) return null;
	// I-204: no branch known means it cannot be the claim holder's; an unclaimed intent links anyway.
	const branch = await forge
		?.branch?.(pr)
		// Branch unknown: only an unclaimed intent links (linkPrByTitle).
		.catch(() => null);
	if (!(await linkPrByTitle(ctx, pr, title, branch ?? null))) return null;
	return (await byPr())[0] ?? null;
}

/**
 * I-241: what a plan is made from besides the commit: the PR's intent and the gate versions it
 * proposes. A re-run plans again only when this changed since the plan was pinned.
 */
async function basisOf(ctx: OpContext, ci: CiClaims) {
	const intent = await intentOfPr(ctx, ci.pr);
	const changes = ci.pr == null ? [] : await proposedChanges(ctx, ci);
	return {
		intent,
		proposed: changes.map((c) => `${c.gate_id} ${c.def_hash ?? 'retired'}`).sort()
	};
}

/** The gates a run must measure (I-44), computed from what is active now and what the commit carries (I-408). */
async function freshPlan(
	ctx: OpContext,
	ci: CiClaims,
	basis?: Awaited<ReturnType<typeof basisOf>>
): Promise<Plan> {
	const { intent, proposed } = basis ?? (await basisOf(ctx, ci));
	const active = (await plannedGates(ctx, intent?.id ?? null)) as Planned[];
	const held = await heldByCommit(ctx, ci, active, intent?.id ?? null);
	// I-408: a push on main, next or live measures the versions its commit carries, by hash.
	const planned = await gatesCarried(ctx, ci, active, held);
	const gates = await withChanges(ctx, ci, planned, RUNNABLE);
	return {
		commit: ci.sha,
		ref: ci.ref,
		pr: ci.pr,
		intent: intent ? `I-${intent.seq}` : null,
		proposed,
		gates,
		base: await mergeBase(ci)
	};
}

/** I-298: the names of the gate versions a fresh plan holds that a pinned one does not. */
function unplanned(pinned: Plan, fresh: Plan) {
	const planned = new Set(pinned.gates.map((g) => `${g.gate_id} ${g.def_hash}`));
	return fresh.gates.filter((g) => !planned.has(`${g.gate_id} ${g.def_hash}`)).map((g) => g.name);
}

/** Whether a pinned plan was made from the same intent and proposed versions as now. */
function sameBasis(plan: Plan, basis: Awaited<ReturnType<typeof basisOf>>) {
	const intent = basis.intent ? `I-${basis.intent.seq}` : null;
	return plan.intent === intent && plan.proposed?.join('\n') === basis.proposed.join('\n');
}

/**
 * I-76: the run's plan, pinned. The first call of a run fixes it; every later call of the same
 * run (the report job, reuse, finish) gets exactly that plan back, so a gate activated by a merge
 * while the run measured is not demanded from it. A new run plans afresh.
 * I-241: a re-run (a new attempt, same run id) plans again when the PR's intent or its proposed
 * gate versions changed since, and keeps the pinned plan otherwise; within an attempt it never moves.
 */
async function planFor(ctx: OpContext, ci: CiClaims): Promise<Plan> {
	const pinned = async () =>
		(
			await ctx.db.query<{ plan: Plan; attempt: number }>(
				'SELECT plan, attempt FROM run_plan WHERE run_id = $1 AND commit_sha = $2 AND ref = $3',
				[ci.runId, ci.sha, ci.ref]
			)
		)[0];
	const found = await pinned();
	if (found && (ci.attempt == null || ci.attempt <= found.attempt)) return found.plan;
	if (found) {
		const basis = await basisOf(ctx, ci);
		// I-298: also when a merge activated a gate version since: the re-run must measure it.
		const fresh = await freshPlan(ctx, ci, basis);
		const keep = sameBasis(found.plan, basis) && unplanned(found.plan, fresh).length === 0;
		const plan = keep ? found.plan : fresh;
		// Two jobs of the new attempt racing to plan get the one that was stored first.
		await ctx.db.query(
			'UPDATE run_plan SET plan = $3, attempt = $2, at = now() WHERE run_id = $1 AND attempt < $2',
			[ci.runId, ci.attempt, JSON.stringify(plan)]
		);
		return (await pinned())?.plan ?? plan;
	}
	await ctx.db.query(
		`INSERT INTO run_plan (run_id, commit_sha, ref, plan, attempt) VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (run_id) DO NOTHING`,
		[ci.runId, ci.sha, ci.ref, JSON.stringify(await freshPlan(ctx, ci)), ci.attempt ?? 1]
	);
	// Two jobs racing to plan get the one that was stored first.
	return (await pinned())?.plan ?? freshPlan(ctx, ci);
}

/** The judge check's text: what was planned, and each reason it is red or what main measures next. */
function summaryOf(
	ci: CiClaims,
	planned: number,
	r: Record<'failing' | 'missing' | 'open' | 'stale' | 'later', string[]>
) {
	return [
		`${planned} gates planned for ${ci.ref} at ${ci.sha.slice(0, 7)}.`,
		r.failing.length ? `Failed: ${r.failing.join(', ')}` : '',
		r.missing.length ? `Not reported: ${r.missing.join(', ')}` : '',
		r.open.length
			? `Open on the intent (tick or drop each todo, then run the gates again): ${r.open.join('; ')}`
			: '',
		r.stale.length
			? `Activated since this run was planned, not measured here: ${r.stale.join(', ')}. The run is started again to measure them.`
			: r.later.length
				? `Activated since this run was planned, measured on main's next run: ${r.later.join(', ')}`
				: ''
	]
		.filter(Boolean)
		.join('\n\n');
}

/**
 * I-53: the run's verdict as one check. Every planned gate needs a verdict for this commit and
 * ref under its active version, and the newest must pass.
 */
export async function finish(ctx: OpContext, ci: CiClaims, headSha: string) {
	const pinned = await planFor(ctx, ci);
	const { gates } = pinned;
	const verdicts = await ctx.db.query<{ gate_id: string; def_hash: string; pass: boolean }>(
		`SELECT DISTINCT ON (gate_id, def_hash) gate_id, def_hash, pass FROM verdict
		 WHERE commit_sha = $1 AND ref = $2 ORDER BY gate_id, def_hash, at DESC, xmin::text::bigint DESC`,
		[ci.sha, ci.ref]
	);
	const passOf = new Map(verdicts.map((v) => [`${v.gate_id} ${v.def_hash}`, v.pass]));
	const missing = gates.filter((g) => !passOf.has(`${g.gate_id} ${g.def_hash}`)).map((g) => g.name);
	const failing = gates
		.filter((g) => passOf.get(`${g.gate_id} ${g.def_hash}`) === false)
		.map((g) => g.name);
	// I-144: an intent's PR merges only with nothing open: every todo closed, its gates green here.
	const [own] =
		ci.pr != null
			? await ctx.db.query<{ id: string }>('SELECT id FROM intent WHERE pr_number = $1', [ci.pr])
			: [];
	const open = own ? await openWork(ctx, own.id, ci) : [];
	// I-76: on main a gate that went active after the run planned is measured by main's next run.
	// I-298: a PR's green counts only against the gates active now; the run goes again to measure them.
	const later = unplanned(pinned, await freshPlan(ctx, ci));
	const stale = ci.pr != null ? later : [];
	const conclusion: 'success' | 'failure' =
		missing.length || failing.length || open.length || stale.length ? 'failure' : 'success';
	const title =
		conclusion === 'success'
			? `${gates.length} gates passed`
			: `${failing.length} failed, ${missing.length} not reported, ${open.length} open` +
				(stale.length ? `, ${stale.length} activated since` : '');
	const summary = summaryOf(ci, gates.length, { failing, missing, open, stale, later });
	// I-166: which head this run's check is on, so a change to the open work can post it again.
	if (ci.pr != null)
		await ctx.db.query(
			'UPDATE run_plan SET pr = $2, head_sha = $3, finished_at = now() WHERE run_id = $1',
			[ci.runId, ci.pr, headSha]
		);
	// I-275: the run is one record on its intent, with its counts; failing verdicts have their own.
	if (own)
		await appendTrace(ctx, {
			about: [own.id],
			kind: 'measured',
			title: `Gate run on ${ci.sha.slice(0, 7)}: ${title}`.slice(0, 200),
			description: `${gates.length - failing.length - missing.length} of ${gates.length} gates passed on ${ci.ref}.`,
			summary,
			outcome: conclusion === 'success' ? 'ok' : 'fail',
			data: {
				run: ci.runId,
				sha: ci.sha,
				ref: ci.ref,
				planned: gates.length,
				passed: gates.length - failing.length - missing.length,
				failed: failing,
				missing,
				open
			}
		});
	// I-249: through the outbox: a refused post waits and is sent again, never lost.
	const sent = await send(ctx, {
		kind: 'check',
		check: { sha: headSha, name: CHECK_NAME, conclusion, title, summary }
	});
	// I-298: GitHub refuses a re-run while the run still goes; the outbox sends it again until it ends.
	if (stale.length && /^\d+$/.test(ci.runId))
		await send(ctx, { kind: 'heal', action: { do: 'rerun', run: Number(ci.runId) } });
	return { conclusion, missing, failing, open, posted: sent !== 'none' };
}

const sha64 = z.string().regex(/^[0-9a-f]{64}$/);
const report = z.object({
	gate_id: z.uuid(),
	def_hash: sha64,
	value: z.number(),
	ms: z.number().int().min(0).optional(),
	log: z.string().max(2_000_000).optional(),
	// I-239: what the run read (its manifest); the judge keeps it only from a push on main, next
	// or live, and hashes it from the commit's git tree itself.
	inputs: z
		.object({ files: z.array(z.string().regex(/^[fdp]:[^\0]{1,1024}$/)).max(20_000) })
		.strict()
		.optional(),
	// I-397: whether main's runner measured it in the sandbox; the judge refuses one that did not.
	sandboxed: z.boolean().optional()
});
/** A gate version's source by its hash, as base64; only hashes some version names (I-300: also gate.preview). */
export async function sourceOf(ctx: OpContext, hash: string) {
	const known = await one(ctx.db.query('SELECT 1 FROM gate_def WHERE source_hash = $1', [hash]));
	const bytes = await ctx.files.get(`blobs/${hash}`);
	if (!bytes) throw new OpError(404, 'not_found');
	return Buffer.from(bytes).toString('base64');
}

/** I-96: each report judged as gate.report would; one refusal does not lose the others. */
async function judgeAll(ctx: OpContext, reports: z.infer<typeof report>[]) {
	const results = [];
	for (const r of reports)
		results.push(
			await judgeReport(ctx, ctx.ci!, r, { run: true }).then(
				(verdict) => ({ gate_id: r.gate_id, verdict }),
				(e: unknown) => {
					if (!(e instanceof OpError)) throw e;
					return { gate_id: r.gate_id, error: e.message };
				}
			)
		);
	return { results };
}

/**
 * I-22, I-321: a commit the gate runner's bisect blamed (on main, or in next's train) is reverted
 * by live: one outbox write per commit, which opens the revert PR as the App. Answers the PR's
 * intent when it is still unsigned work to hand back.
 */
async function blamed(ctx: OpContext, pr: number, sha: string, failed: string[]) {
	const [i] = await ctx.db.query<{ id: string; seq: string; state: string }>(
		'SELECT id, seq, state FROM intent WHERE pr_number = $1',
		[pr]
	);
	const open = i && (UNSIGNED as readonly string[]).includes(i.state) ? i : null;
	await send(ctx, {
		kind: 'revert',
		sha,
		pr,
		intent: open ? `I-${open.seq}` : null,
		gates: failed
	});
	return open;
}

export const ciOps = [
	defineOp({
		name: 'gate.sources',
		kind: 'query',
		description: "I-96: many gate versions' sources in one call, by hash, as base64.",
		input: z.object({ hashes: z.array(sha64).max(500) }),
		run: async (ctx, { hashes }) => {
			const found = await Promise.all(
				hashes.map(async (h) => [h, await sourceOf(ctx, h)] as const)
			);
			return { sources: Object.fromEntries(found) };
		}
	}),
	defineOp({
		name: 'gate.reports',
		kind: 'mutation',
		description:
			"I-96: several gates' measurements for the token's commit in one call; each is judged on its own, and the answer holds a verdict or the refusal per gate.",
		input: z.object({ reports: z.array(report).max(100) }),
		run: (ctx, { reports }) => judgeAll(ctx, reports)
	}),
	// I-68: CI runs once per tree; promotions to next and live carry its pass.
	defineOp({
		name: 'ci.passed',
		kind: 'mutation',
		description:
			"CI passed on a push to main (only ci.yml's token from main may call it). The judge records the commit with its git tree (asked of GitHub) and posts the check 'maia ci' on it. Takes no input: the run cannot name a tree.",
		input: z.object({}).strict(),
		run: (ctx) => recordCiPass(ctx, ctx.ci!)
	}),
	defineOp({
		name: 'ci.carry',
		kind: 'mutation',
		description:
			"A push to next: the judge posts 'maia ci' on the token's commit, success when CI passed a main commit with the same git tree, failure otherwise. The live promotion PR's head is this commit.",
		input: z.object({}).strict(),
		run: (ctx) => {
			if (pushedBranch(ctx.ci) !== 'next') throw new OpError(400, 'next_only');
			return carryCiPass(ctx, ctx.ci!);
		}
	}),
	defineOp({
		name: 'gate.apply',
		kind: 'mutation',
		description:
			"I-14: a push to main landed this PR, so the judge activates and retires what its intent proposed, before main's plan is made.",
		input: z.object({ pr: z.number().int().positive() }),
		run: async (ctx, { pr }) => {
			if (pushedBranch(ctx.ci) !== 'main') throw new OpError(400, 'main_only');
			const applied = await applyGateChanges(ctx, pr);
			if (applied.length) await recheckOpen(ctx, pr);
			return { applied };
		}
	}),
	defineOp({
		name: 'gate.revert',
		kind: 'mutation',
		description:
			"I-379: a push to main landed the revert of these main commits, so the judge puts back the gate versions each one's merge applied, before main's plan is made. Code and gate versions so leave main together; a commit no merge applied changes nothing.",
		input: z.object({
			shas: z
				.array(z.string().regex(/^[0-9a-f]{40}$/))
				.min(1)
				.max(50)
		}),
		run: async (ctx, { shas }) => {
			if (pushedBranch(ctx.ci) !== 'main') throw new OpError(400, 'main_only');
			return { restored: await restoreReverted(ctx, shas) };
		}
	}),
	defineOp({
		name: 'gate.plan',
		kind: 'mutation',
		description:
			"The gates to run for the token's run: the active global gates and the gates of delivered intents (merged, proposal, shipping, live) everywhere, plus, on a PR, its own intent's gates. A PR so measures everything main will after it merges (I-44). Gates of other intents still being built are written first and fail until they ship, so no other run measures them. I-76: the plan is pinned to the run; asking again in the same run returns the same plan.",
		input: z.object({}),
		run: (ctx) => planFor(ctx, ctx.ci!)
	}),
	defineOp({
		name: 'gate.source',
		kind: 'query',
		description: "A gate version's source, by its hash, as base64.",
		input: z.object({ hash: sha64 }),
		run: async (ctx, { hash }) => ({ hash, base64: await sourceOf(ctx, hash) })
	}),
	defineOp({
		name: 'gate.report',
		kind: 'mutation',
		description:
			"Report one gate's measurement for the token's commit; the judge returns the verdict.",
		input: report,
		run: (ctx, r) => judgeReport(ctx, ctx.ci!, r, { run: true })
	}),
	defineOp({
		name: 'gate.reuse',
		kind: 'mutation',
		description:
			"I-66: a tree is measured once. The judge looks, in its own verdicts, for a commit with the same git tree as the token's (asked of GitHub) where every planned gate at its active version passed and still passes against today's baseline; if so it judges those values again for this run and nothing needs measuring. I-239: a gate this commit and tree never judged is reused when a run passed the same version on the same inputs: the files a push run on main, next or live read, hashed by the judge from this commit's git tree (asked of GitHub). I-322: on a PR that run may be another PR's (one shared store); main, next and live stand only on push runs. Only a verdict carrying the judge's seal is reused. I-302: never a Security gate: only the same tree stands in for its run. Takes no input: the run cannot claim a pass.",
		input: z.object({}).strict(),
		run: async (ctx) => {
			const ci = ctx.ci!;
			const { gates } = await planFor(ctx, ci);
			return reuseVerdicts(ctx, ci, gates);
		}
	}),
	defineOp({
		name: 'gate.finish',
		kind: 'mutation',
		description:
			"End the token's run (I-53): the judge posts the required check 'maia judge' on the head commit (head_sha, required on a PR), success only when every planned gate was reported for this commit and passed.",
		input: z.object({
			head_sha: z
				.string()
				.regex(/^[0-9a-f]{40}$/)
				.optional()
		}),
		run: (ctx, { head_sha }) => {
			const ci = ctx.ci!;
			if (ci.pr != null && !head_sha)
				throw new OpError(400, 'bad_input: head_sha is required on a PR');
			return finish(ctx, ci, head_sha ?? ci.sha);
		}
	})
];

/** Which branch a push token is for; state ops accept only pushes. */
function pushedBranch(ci: CiClaims | undefined) {
	if (!ci || ci.event !== 'push') throw new OpError(400, 'push_only');
	return /^refs\/heads\/(main|next|live)$/.exec(ci.ref)?.[1] ?? null;
}

/** States each branch moves intents from, and to. */
const ADVANCE: Record<'next' | 'live', { from: string[]; to: string }> = {
	// I-78: on next an intent stays merged (next_at says next is checking it) until next is green.
	next: { from: ['merged'], to: 'merged' },
	live: { from: [...LANDING], to: 'live' }
};

/**
 * I-49: a blamed intent goes back to a worker. Its PR is cleared (the worker board skips intents
 * with one) and it is delegated to claude again (opening the PR had ended the delegation, I-43).
 */
async function handBack(ctx: OpContext, i: { id: string; state: string }, pr: number, why: string) {
	// I-379: its gate versions stay while its code is on main; gate.revert puts them back when the
	// revert lands, so main never runs one without the other.
	await ctx.db.query(
		`UPDATE intent SET merge_sha = NULL, pr_number = NULL, next_at = NULL,
		   delegate_to = 'claude', delegated_at = now() WHERE id = $1`,
		[i.id]
	);
	await appendTrace(ctx, {
		about: [i.id],
		kind: 'note',
		title: `PR #${pr} cleared: back to a worker`,
		description: 'Delegated to claude again so a worker fixes it and ships a new PR.'
	});
	// I-215: the cloud worker takes it again from a fresh draft, and fixes it forward.
	const [it] = await ctx.db.query<{ name: string; title: string }>(
		`SELECT 'I-' || seq AS name, title FROM intent WHERE id = $1`,
		[i.id]
	);
	if (it) await startWorker(ctx, { id: i.id, ...it }, 'hand_back');
	// The state record stays the newest, as before (G-21).
	await moveIntent(ctx, i.id, i.state, 'working', why);
}

/**
 * I-379: the revert of these main commits landed. Each merge's applied gate changes go back,
 * traced on its intent; the names of the gates put back.
 */
async function restoreReverted(ctx: OpContext, shas: string[]) {
	const rows = await ctx.db.query<{ intent_id: string; applied_sha: string }>(
		`SELECT DISTINCT intent_id, applied_sha FROM gate_change
		 WHERE applied_sha = ANY($1::text[]) AND applied_at IS NOT NULL`,
		[shas]
	);
	const put: { intent_id: string; sha: string; ids: string[] }[] = [];
	for (const r of rows) {
		const ids = await restoreGateChanges(ctx, r.intent_id, r.applied_sha);
		if (ids.length) put.push({ intent_id: r.intent_id, sha: r.applied_sha, ids });
	}
	const names = new Map(
		(
			await ctx.db.query<{ id: string; name: string }>(
				`SELECT id, 'G-' || seq AS name FROM gate WHERE id = ANY($1::uuid[]) ORDER BY seq`,
				[put.flatMap((p) => p.ids)]
			)
		).map((g) => [g.id, g.name])
	);
	for (const p of put)
		await appendTrace(ctx, {
			about: [p.intent_id, ...p.ids],
			kind: 'decided',
			title: `${p.ids.map((id) => names.get(id)).join(', ')} put back: the revert of ${p.sha.slice(0, 7)} landed at main ${ctx.ci!.sha.slice(0, 7)}`
		});
	return put.flatMap((p) => p.ids.map((id) => names.get(id)!));
}

/** I-67, I-222: judges a value a push job reports against every active gate of that runner and path. */
async function judgeReported(
	ctx: OpContext,
	runner: string,
	path: string,
	value: number,
	unit: string
) {
	const gates = await ctx.db.query<{ gate_id: string; def_hash: string }>(
		`SELECT g.id AS gate_id, g.def_hash FROM gate g JOIN gate_def d ON d.gate_id = g.id AND d.def_hash = g.def_hash
		 WHERE g.state = 'active' AND d.runner = $1 AND d.spec->>'path' = $2 ORDER BY g.seq`,
		[runner, path]
	);
	const verdicts = [];
	for (const g of gates)
		verdicts.push(
			await judgeReport(ctx, ctx.ci!, { ...g, value, log: `${path}: ${value} ${unit}` })
		);
	return verdicts;
}

// I-9, I-78: merged, proposal and live follow git. Only the pinned runner reports, per push.
export const stateOps = [
	// I-67: a stage's wall time, judged against the stage's duration gates. I-242: on next, the
	// runner also says how long Neon kept the old version answering; next is judged without it.
	defineOp({
		name: 'stage.report',
		kind: 'mutation',
		description:
			"How long this push's stage took, in seconds (main: measure and report; next: deploy, smoke check and gates; live: deploy and advance). The stage comes from the token. On next, switch is how long of it Neon kept the old version answering after the deploy completed (I-242): next is judged on seconds - switch (at least 1), and the answer names stage_seconds and switch beside it; switch is refused elsewhere. Each active duration gate of the stage judges the median of its last five times.",
		input: z.object({
			seconds: z
				.number()
				.positive()
				.max(24 * 3600),
			switch: z
				.number()
				.min(0)
				.max(24 * 3600)
				.optional()
		}),
		run: async (ctx, input) => {
			const stage = pushedBranch(ctx.ci);
			if (!stage) throw new OpError(400, 'push_only');
			if (input.switch != null && stage !== 'next') throw new OpError(400, 'switch_next_only');
			const wait = input.switch ?? 0;
			const seconds = wait ? Math.max(1, input.seconds - wait) : input.seconds;
			const unit = stage === 'next' ? `s (stage ${input.seconds} s, Neon's switch ${wait} s)` : 's';
			const verdicts = await judgeReported(ctx, 'duration', `stage/${stage}`, seconds, unit);
			return { stage, seconds, stage_seconds: input.seconds, switch: wait, verdicts };
		}
	}),
	// I-222: the runtime invariant count on next, read from /health after the smoke run.
	defineOp({
		name: 'runtime.report',
		kind: 'mutation',
		description:
			"How many runtime invariants broke on next, as its /health answers after the smoke run (next's push only). Each active runtime gate (spec.path runtime/invariants) judges the count; a failing one keeps the train from being proposed.",
		input: z.object({ invariants: z.number().int().min(0).max(1e9) }),
		run: async (ctx, { invariants }) => {
			if (pushedBranch(ctx.ci) !== 'next') throw new OpError(400, 'next_only');
			const verdicts = await judgeReported(
				ctx,
				'runtime',
				'runtime/invariants',
				invariants,
				'broken invariants'
			);
			return { verdicts };
		}
	}),
	// I-379: the planned gates whose locked source is not main's committed file.
	defineOp({
		name: 'gate.divergence',
		kind: 'mutation',
		description:
			"The planned gates whose locked source differs from main's committed file at their spec.path, as main's push job reads them from git (a gate with no file there is not counted). Each active divergence gate (spec.path divergence/gate-sources) judges how many there are; the log names them.",
		input: z.object({ gates: z.array(z.string().regex(/^G-\d+$/)).max(1000) }),
		run: async (ctx, { gates }) => {
			if (pushedBranch(ctx.ci) !== 'main') throw new OpError(400, 'main_only');
			const unit = gates.length ? `not main's file (${gates.join(', ')})` : "not main's file";
			const verdicts = await judgeReported(
				ctx,
				'divergence',
				'divergence/gate-sources',
				gates.length,
				unit
			);
			return { verdicts };
		}
	}),
	defineOp({
		name: 'state.merged',
		kind: 'mutation',
		description:
			"A push to main landed this PR: its intent becomes merged, with the token's commit and the paths the merge touched (paths, from main's checkout; I-272).",
		input: z.object({
			pr: z.number().int().positive(),
			paths: z.array(z.string().min(1).max(500)).max(5000).optional()
		}),
		run: async (ctx, { pr, paths }) => {
			if (pushedBranch(ctx.ci) !== 'main') throw new OpError(400, 'main_only');
			const [i] = await ctx.db.query<{ id: string; seq: string; state: string }>(
				'SELECT id, seq, state FROM intent WHERE pr_number = $1',
				[pr]
			);
			if (!i || !(BUILDING as readonly string[]).includes(i.state)) return { moved: [] };
			// A runner that did not call gate.apply still lands the changes with the merge.
			if ((await applyGateChanges(ctx, pr)).length) await recheckOpen(ctx, pr);
			await ctx.db.query(
				'UPDATE intent SET merge_sha = $2, merge_paths = $3, queued_at = NULL WHERE id = $1',
				[i.id, ctx.ci!.sha, paths ?? null]
			);
			await moveIntent(
				ctx,
				i.id,
				i.state,
				'merged',
				`PR #${pr} landed on main as ${ctx.ci!.sha.slice(0, 7)}`
			);
			return { moved: [`I-${i.seq}`] };
		}
	}),
	defineOp({
		name: 'state.candidates',
		kind: 'query',
		description: 'Intents whose merge commit may now be on the pushed branch (next or live).',
		input: z.object({}),
		run: async (ctx) => {
			const branch = pushedBranch(ctx.ci);
			if (branch !== 'next' && branch !== 'live') throw new OpError(400, 'next_or_live_only');
			const rows = await ctx.db.query<{ seq: string; merge_sha: string }>(
				`SELECT seq, merge_sha FROM intent WHERE merge_sha IS NOT NULL AND state = ANY($1::text[]) ORDER BY seq`,
				[ADVANCE[branch].from]
			);
			return { candidates: rows.map((r) => ({ intent: `I-${r.seq}`, merge_sha: r.merge_sha })) };
		}
	}),
	defineOp({
		name: 'state.advance',
		kind: 'mutation',
		description:
			'These merge commits are on the pushed branch and its environment serves them: next marks their intents as being checked on next (they stay merged), live moves them to live.',
		input: z.object({ shas: z.array(z.string().regex(/^[0-9a-f]{40}$/)).max(200) }),
		run: async (ctx, { shas }) => {
			const branch = pushedBranch(ctx.ci);
			if (branch !== 'next' && branch !== 'live') throw new OpError(400, 'next_or_live_only');
			const { from, to } = ADVANCE[branch];
			if (branch === 'next') {
				// I-78: on next a merged intent is being checked; it moves to proposal once next is green.
				const rows = await ctx.db.query<{ id: string; seq: string }>(
					`UPDATE intent SET next_at = now(), updated_at = now()
					 WHERE merge_sha = ANY($1::text[]) AND ${STATE_IS('state', 'merged')} AND next_at IS NULL RETURNING id, seq`,
					[shas]
				);
				for (const r of rows)
					await appendTrace(ctx, {
						about: [r.id],
						kind: 'note',
						title: `On next at ${ctx.ci!.sha.slice(0, 7)}: being checked`
					});
				return { moved: rows.map((r) => `I-${r.seq}`) };
			}
			const rows = await ctx.db.query<{ id: string; seq: string; state: string }>(
				`SELECT id, seq, state FROM intent WHERE merge_sha = ANY($1::text[]) AND state = ANY($2::text[])`,
				[shas, from]
			);
			for (const r of rows)
				await moveIntent(
					ctx,
					r.id,
					r.state,
					to,
					`On ${branch} at ${ctx.ci!.sha.slice(0, 7)}, served by ${branch}`
				);
			return { moved: rows.map((r) => `I-${r.seq}`) };
		}
	}),
	// I-59: the merge queue is testing this PR; the board says so, and a drop says why.
	defineOp({
		name: 'state.queue',
		kind: 'mutation',
		description:
			"A merge-queue run of the token's PR: 'queued' marks its intent as waiting in the queue; 'dropped' clears the mark and writes why (the failing gates) to its trace.",
		input: z.object({
			status: z.enum(['queued', 'dropped']),
			gates: z.array(z.string().max(20)).max(50).optional()
		}),
		run: async (ctx, { status, gates }) => {
			const ci = ctx.ci;
			if (!ci || ci.event !== 'merge_group' || ci.pr == null)
				throw new OpError(400, 'merge_queue_only');
			const [i] = await ctx.db.query<{ id: string; seq: string }>(
				`UPDATE intent SET queued_at = CASE WHEN $2 = 'queued' THEN now() ELSE NULL END
				 WHERE pr_number = $1 RETURNING id, seq`,
				[ci.pr, status]
			);
			if (!i) return { intent: null };
			if (status === 'dropped')
				await appendTrace(ctx, {
					about: [i.id],
					kind: 'blocked',
					title: `Dropped from the merge queue: ${gates?.length ? gates.join(', ') : 'the run failed'}`,
					description: `PR #${ci.pr} failed on top of main at ${ci.sha.slice(0, 7)}; the rest of the queue moves on.`,
					outcome: 'fail'
				});
			return { intent: `I-${i.seq}` };
		}
	}),
	// I-56: next measured every gate green; the intents it carries wait for a person's signature.
	defineOp({
		name: 'state.propose',
		kind: 'mutation',
		description:
			'next measured every planned gate green at this push: merged intents whose merge commits it carries move to proposal (I-78), and one release of everything in proposal opens for this commit, where a person signs it with a passkey (I-11).',
		input: z.object({ shas: z.array(z.string().regex(/^[0-9a-f]{40}$/)).max(200) }),
		run: async (ctx, { shas }) => {
			if (pushedBranch(ctx.ci) !== 'next') throw new OpError(400, 'next_only');
			const rows = await ctx.db.query<{ id: string; seq: string }>(
				`SELECT id, seq FROM intent WHERE merge_sha = ANY($1::text[]) AND ${STATE_IS('state', 'merged')}`,
				[shas]
			);
			for (const r of rows)
				await moveIntent(
					ctx,
					r.id,
					'merged',
					'proposal',
					`Every check green on next at ${ctx.ci!.sha.slice(0, 7)}: ready to sign`
				);
			// I-11: one release for this next commit, waiting for a person's passkey signature.
			return { moved: rows.map((r) => `I-${r.seq}`), release: await openRelease(ctx, ctx.ci!.sha) };
		}
	}),
	// I-10: a red main finds its guilty intent and hands it back.
	defineOp({
		name: 'state.last_green',
		kind: 'query',
		description:
			"main's newest commit whose verdicts all passed: the lower bound when a red main is bisected.",
		input: z.object({}),
		run: async (ctx) => {
			if (pushedBranch(ctx.ci) !== 'main') throw new OpError(400, 'main_only');
			const [row] = await ctx.db.query<{ commit_sha: string }>(
				`SELECT commit_sha FROM verdict WHERE ref = 'refs/heads/main'
				 GROUP BY commit_sha HAVING bool_and(pass)
				 ORDER BY max(at) DESC, max(xmin::text::bigint) DESC LIMIT 1`
			);
			return { sha: row?.commit_sha ?? null };
		}
	}),
	defineOp({
		name: 'state.red',
		kind: 'mutation',
		description:
			"Bisect on main blamed this PR's commit: live opens a PR that reverts it (I-321), and its intent goes back to working with the failing gates.",
		input: z.object({
			pr: z.number().int().positive(),
			sha: z.string().regex(/^[0-9a-f]{40}$/),
			gates: z.array(z.string().max(20)).min(1).max(50)
		}),
		run: async (ctx, { pr, sha, gates }) => {
			if (pushedBranch(ctx.ci) !== 'main') throw new OpError(400, 'main_only');
			const i = await blamed(ctx, pr, sha, gates);
			if (!i) return { moved: [] };
			await appendTrace(ctx, {
				about: [i.id],
				kind: 'blocked',
				title: `Red on main: ${gates.join(', ')}`,
				description: `Bisect blamed ${sha.slice(0, 7)} (PR #${pr}) at main ${ctx.ci!.sha.slice(0, 7)}`,
				summary: `The commit of PR #${pr} turned these gates red on main: ${gates.join(', ')}. Live opens a PR that reverts it and merges itself (I-22, I-321); by hand:\n\n\`\`\`\ngit revert ${sha}\n\`\`\`\n\nThen fix the change and ship it again as a new PR.`
			});
			await handBack(ctx, i, pr, `Red on main at ${ctx.ci!.sha.slice(0, 7)}`);
			return { moved: [`I-${i.seq}`] };
		}
	}),
	// I-24: a red train on next holds back only its guilty intent; the rest ride on.
	defineOp({
		name: 'state.red_train',
		kind: 'mutation',
		description:
			"next's smoke check failed after a promotion and the train bisect blamed this PR's commit on main: live opens a PR into main that reverts it (I-321) and its intent goes back to working; the train's other intents are untouched.",
		input: z.object({
			pr: z.number().int().positive(),
			sha: z.string().regex(/^[0-9a-f]{40}$/),
			checks: z.array(z.string().max(40)).min(1).max(20)
		}),
		run: async (ctx, { pr, sha, checks }) => {
			if (pushedBranch(ctx.ci) !== 'next') throw new OpError(400, 'next_only');
			const i = await blamed(ctx, pr, sha, checks);
			if (!i) return { moved: [] };
			await appendTrace(ctx, {
				about: [i.id],
				kind: 'blocked',
				title: `Red on next: ${checks.join(', ')}`,
				description: `Train bisect blamed ${sha.slice(0, 7)} (PR #${pr}) at next ${ctx.ci!.sha.slice(0, 7)}`,
				summary: `After the promotion, next's smoke check failed (${checks.join(', ')}) and a local run of each train commit blamed PR #${pr}. The rest of the train moves on. Live opens a revert PR into main that merges itself (I-22, I-321); by hand:\n\n\`\`\`\ngit revert ${sha}\n\`\`\`\n\nThen fix the change and ship it again as a new PR.`
			});
			await handBack(ctx, i, pr, `Red on next at ${ctx.ci!.sha.slice(0, 7)}`);
			return { moved: [`I-${i.seq}`] };
		}
	})
];
