// I-264: the outbox's writes about one post (api/ops/forge-outbox.ts): Zernio's publish, read,
// reschedule and cancel, and a post's link to its live URL, a write to our own store.
import { getPublisher } from '../zernio';
import type { Write } from './forge-outbox';
import type { OpContext } from './registry';

/** The writes that are about one post: one unsent write of each kind per post. */
export const POST_WRITES = ['publish', 'read', 'reschedule', 'cancel', 'link'] as const;
export type PostWrite = Extract<Write, { kind: (typeof POST_WRITES)[number] }>;
export const isPostWrite = (w: Write): w is PostWrite =>
	(POST_WRITES as readonly string[]).includes(w.kind);

/** I-264: a post's link, once: the artifact is made only while the post points at none. */
async function link(ctx: OpContext, w: Extract<Write, { kind: 'link' }>) {
	await ctx.db.query(
		`WITH a AS (
		   INSERT INTO artifact (id, kind, title, url, created_by)
		   SELECT gen_random_uuid(), 'other', $2, $3, 'zernio' FROM content_post
		   WHERE id = $1 AND artifact_id IS NULL RETURNING id)
		 UPDATE content_post p SET artifact_id = a.id, updated_at = now() FROM a WHERE p.id = $1`,
		[w.post, `${w.platform} post`, w.url]
	);
}

/** I-264: a post's write to Zernio; its answer (a Publication) goes back to the post actor. */
export async function deliverPost(ctx: OpContext, w: PostWrite): Promise<unknown> {
	if (w.kind === 'link') return link(ctx, w);
	const zernio = getPublisher();
	if (w.kind === 'publish') return zernio.publish(w.input);
	if (w.kind === 'read') return zernio.read(w.externalId);
	if (w.kind === 'reschedule') return zernio.reschedule(w.externalId, w.scheduledFor, w.timezone);
	return zernio.cancel(w.externalId);
}
