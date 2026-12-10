// I-83: delivered states follow what the branches contain. The runner reads the history; this
// sets every intent it names accordingly, so a lost or odd event cannot leave a card wrong.
import * as z from 'zod';
import { restoreGateChanges } from '../judge';
import { appendTrace, moveIntent } from './intents';
import { defineOp, OpError, type OpContext } from './registry';

type Row = {
	id: string;
	name: string;
	state: string;
	delegate_to: string | null;
	next_at: string | null;
};
type Delivered = { name: string; sha: string; next: boolean; live: boolean };

const DELIVERED = ['merged', 'proposal', 'shipping', 'live'];
const name = z.string().regex(/^I-\d+$/);

/**
 * Only forward (I-106): a report that says less than the card does is a deploy still running.
 * Only a revert takes delivered work back.
 */
function stateFor(row: Row, git: Delivered) {
	if (git.live) return 'live';
	return DELIVERED.includes(row.state) ? row.state : 'merged';
}

/** Makes one delivered intent match; true when its state changed. */
async function deliver(ctx: OpContext, row: Row, git: Delivered) {
	const to = stateFor(row, git);
	const checking = to === 'merged' && git.next;
	if (row.state === to && !row.delegate_to && (!checking || row.next_at)) return false;
	// Delivered work is offered to nobody.
	await ctx.db.query(
		`UPDATE intent SET merge_sha = $2, delegate_to = NULL, delegated_at = NULL, queued_at = NULL,
		   next_at = CASE WHEN $3 THEN coalesce(next_at, now()) WHEN $4 THEN next_at END,
		   updated_at = now() WHERE id = $1`,
		[row.id, git.sha, checking, to === 'merged']
	);
	if (row.state === to) return false;
	await moveIntent(ctx, row.id, row.state, to, `git: ${git.sha.slice(0, 7)} says ${to}`);
	if (!DELIVERED.includes(row.state)) await flagUnapplied(ctx, row);
	return true;
}

/**
 * I-243: git delivers the code, not the gates. Proposals no merge applied (a hand-back restored
 * them, as on I-184) stay drafts; the intent says so instead of reading as done.
 */
async function flagUnapplied(ctx: OpContext, row: Row) {
	const gates = await ctx.db.query<{ id: string; name: string }>(
		`SELECT g.id, 'G-' || g.seq AS name FROM gate_change c JOIN gate g ON g.id = c.gate_id
		 WHERE c.intent_id = $1 AND c.applied_at IS NULL ORDER BY g.seq`,
		[row.id]
	);
	if (!gates.length) return;
	await appendTrace(ctx, {
		about: [row.id, ...gates.map((g) => g.id)],
		kind: 'note',
		title: `Delivered by git, but ${gates.map((g) => g.name).join(', ')} not active`,
		description: 'No merge applied these proposals. Propose them again on a new intent.'
	});
}

/** Its commits were reverted: the work is open again. */
async function undo(ctx: OpContext, row: Row) {
	await restoreGateChanges(ctx, row.id);
	await ctx.db.query(
		`UPDATE intent SET merge_sha = NULL, pr_number = NULL, next_at = NULL, delegate_to = 'claude',
		   delegated_at = now(), updated_at = now() WHERE id = $1`,
		[row.id]
	);
	await appendTrace(ctx, {
		about: [row.id],
		kind: 'note',
		title: 'Reverted on main: back to a worker'
	});
	await moveIntent(ctx, row.id, row.state, 'working', 'git: its commits were reverted on main');
}

export const syncOps = [
	defineOp({
		name: 'state.sync',
		kind: 'mutation',
		description:
			"What git holds, after a green push: each intent named by main's commits (its newest, and whether next and live hold them all) and the intents whose commits were reverted. Their states are set to match; intents no commit names are left alone.",
		input: z.object({
			intents: z
				.array(
					z.object({
						name,
						sha: z.string().regex(/^[0-9a-f]{40}$/),
						next: z.boolean(),
						live: z.boolean()
					})
				)
				.max(5000),
			reverted: z.array(name).max(5000)
		}),
		run: async (ctx, { intents, reverted }) => {
			const ci = ctx.ci;
			if (!ci || ci.event !== 'push' || !/^refs\/heads\/(main|next|live)$/.test(ci.ref))
				throw new OpError(400, 'push_only');
			const git = new Map(intents.map((i) => [i.name, i]));
			const rows = await ctx.db.query<Row>(
				`SELECT id, 'I-' || seq AS name, state, delegate_to, next_at FROM intent
				 WHERE state <> 'archived' ORDER BY seq`
			);
			const moved: string[] = [];
			for (const row of rows) {
				const delivered = git.get(row.name);
				if (delivered) {
					if (await deliver(ctx, row, delivered)) moved.push(row.name);
					continue;
				}
				if (!reverted.includes(row.name) || !DELIVERED.includes(row.state)) continue;
				await undo(ctx, row);
				moved.push(row.name);
			}
			return { moved };
		}
	})
];
