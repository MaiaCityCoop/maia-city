// I-128 Content 3: an approved post goes out through Zernio, and its state comes back. This file
// owns the transitions approved -> scheduled -> publishing -> posted | failed, and cancelling
// (content-contract.md, I-126). Only a post a person approved is sent, with exactly the approved
// content, keyed by its id (Zernio's Idempotency-Key and externalId), so a retry never posts twice.
// Zernio's webhooks (verified) and a reconcile poll set the state; a live URL becomes a resource
// the post points at. Which Zernio is used is api/zernio.ts's call: the fake everywhere but live.
import * as z from 'zod';
import { config } from '../config';
import {
	getPublisher,
	publicationOf,
	stateOf,
	ZERNIO_PLATFORM,
	type Publication,
	type ZernioPost
} from '../zernio';
import { defineOp, OpError, type OpContext } from './registry';

type PostRow = {
	id: string;
	platform: string;
	type: string;
	content: { text?: string; parts?: string[] };
	scheduled_at: string | null;
	state: string;
	approved_at: string | null;
	external_id: string | null;
	resource_id: string | null;
};

const COLUMNS =
	'id, platform, type, content, scheduled_at, state, approved_at, external_id, resource_id';

async function postOf(ctx: OpContext, id: string): Promise<PostRow> {
	const [p] = await ctx.db.query<PostRow>(`SELECT ${COLUMNS} FROM content_post WHERE id = $1`, [
		id
	]);
	if (!p) throw new OpError(404, 'not_found');
	return p;
}

/** The text that goes out: the post's own text, or a thread's parts (X text first). */
function textOf(p: PostRow): string {
	const text = p.content.text ?? p.content.parts?.join('\n\n') ?? '';
	if (!text.trim()) throw new OpError(400, 'bad_content: nothing to publish');
	return text;
}

/** The connected Zernio account for our platform: connecting one in Zernio is all it takes. */
async function accountFor(platform: string) {
	const zernio = ZERNIO_PLATFORM[platform];
	if (!zernio) throw new OpError(400, `not_supported: ${platform}`);
	const found = (await getPublisher().accounts()).find((a) => a.platform === zernio && a.active);
	if (!found) throw new OpError(400, `not_connected: ${platform}`);
	return { zernio, accountId: found.id };
}

/** Writes what Zernio says about a post: state, url, error, and the url as a resource. */
async function apply(ctx: OpContext, post: PostRow, pub: Publication) {
	const state = stateOf(pub.status);
	if (!state) return { state: post.state };
	let resource = post.resource_id;
	if (state === 'posted' && pub.url && !resource) {
		resource = crypto.randomUUID();
		await ctx.db.query(
			`INSERT INTO resource (id, kind, title, url, created_by) VALUES ($1, 'other', $2, $3, $4)`,
			[resource, `${post.platform} post`, pub.url, 'zernio']
		);
	}
	await ctx.db.query(
		`UPDATE content_post SET state = $2, external_id = $3, url = coalesce($4, url), error = $5,
		 resource_id = $6, updated_at = now() WHERE id = $1`,
		[
			post.id,
			state,
			state === 'approved' ? null : pub.externalId || post.external_id,
			pub.url,
			pub.error,
			resource
		]
	);
	return { state };
}

/** A Zernio event for one of our posts, found by Zernio's id; a duplicate event changes nothing. */
export async function applyEvent(
	ctx: OpContext,
	event: { id: string; event: string; post: ZernioPost }
) {
	const fresh = await ctx.db.query(
		`INSERT INTO content_zernio_event (id, event) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id`,
		[event.id, event.event]
	);
	if (!fresh.length) return { applied: false, duplicate: true };
	const pub = publicationOf(event.post);
	const [post] = await ctx.db.query<PostRow>(
		`SELECT ${COLUMNS} FROM content_post WHERE external_id = $1`,
		[pub.externalId]
	);
	if (!post) return { applied: false, duplicate: false };
	return { applied: true, ...(await apply(ctx, post, pub)) };
}

/** Posts Zernio holds that have not settled, read back from Zernio (webhooks can be missed). */
export async function reconcile(ctx: OpContext) {
	const open = await ctx.db.query<PostRow>(
		`SELECT ${COLUMNS} FROM content_post
		 WHERE state IN ('scheduled', 'publishing') AND external_id IS NOT NULL ORDER BY updated_at LIMIT 50`
	);
	let changed = 0;
	for (const post of open) {
		const pub = await getPublisher()
			.read(post.external_id!)
			.catch(() => null);
		if (!pub) continue;
		const { state } = await apply(ctx, post, pub);
		if (state !== post.state) changed++;
	}
	return { checked: open.length, changed };
}

const post = z.string().uuid();
const at = z.string().datetime({ offset: true });

export const contentPublishOps = [
	defineOp({
		name: 'content.publish',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			"Send an approved post to Zernio, which publishes it at its scheduled_at (or now when it has none). Only a post in state approved, with exactly the approved content; keyed by the post's id, so sending it twice never posts twice. Returns { state, url }. Everywhere but live this goes to a fake that cannot publish.",
		input: z.object({ post }),
		run: async (ctx, i) => {
			const p = await postOf(ctx, i.post);
			if (p.state !== 'approved' || !p.approved_at)
				throw new OpError(400, `wrong_state: ${p.state}`);
			const { zernio, accountId } = await accountFor(p.platform);
			const pub = await getPublisher().publish({
				key: p.id,
				text: textOf(p),
				platform: zernio,
				accountId,
				scheduledFor: p.scheduled_at ? new Date(p.scheduled_at).toISOString() : null,
				timezone: config.zernio.timezone
			});
			const { state } = await apply(ctx, p, pub);
			return { state, url: pub.url };
		}
	}),
	defineOp({
		name: 'content.reschedule',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Move a scheduled post to another time at Zernio and here. Only a post in state scheduled.',
		input: z.object({ post, scheduled_at: at }),
		run: async (ctx, i) => {
			const p = await postOf(ctx, i.post);
			if (p.state !== 'scheduled' || !p.external_id)
				throw new OpError(400, `wrong_state: ${p.state}`);
			const when = new Date(i.scheduled_at).toISOString();
			const pub = await getPublisher().reschedule(p.external_id, when, config.zernio.timezone);
			await ctx.db.query(`UPDATE content_post SET scheduled_at = $2 WHERE id = $1`, [p.id, when]);
			return apply(ctx, p, pub);
		}
	}),
	defineOp({
		name: 'content.cancel',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Take a scheduled post back from Zernio before it goes out: it is approved again here and can be published, edited (back to draft) or dropped.',
		input: z.object({ post }),
		run: async (ctx, i) => {
			const p = await postOf(ctx, i.post);
			if (p.state !== 'scheduled' || !p.external_id)
				throw new OpError(400, `wrong_state: ${p.state}`);
			await getPublisher().cancel(p.external_id);
			await ctx.db.query(
				`UPDATE content_post SET state = 'approved', external_id = NULL, updated_at = now() WHERE id = $1`,
				[p.id]
			);
			return { state: 'approved' };
		}
	}),
	defineOp({
		name: 'content.reconcile',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Read every scheduled or publishing post back from Zernio and set its state, url and error; the schedule runs it too, in case a webhook was missed. Returns { checked, changed }.',
		input: z.object({}),
		run: (ctx) => reconcile(ctx)
	})
];
