// The outbox's Stories adapter (I-264): our own store, for what a pure handler may not write
// itself: a posted post's live URL as an artifact the post points at.
import { adapter } from './adapter';

export type LinkWrite = { kind: 'link'; post: string; platform: string; url: string };

export const stories = adapter<LinkWrite>({
	budget: { perMinute: 600, perHour: 36_000 },
	kinds: {
		link: {
			key: (w) => `link:${w.post}`,
			// Once: the artifact is made only while the post points at none.
			deliver: async (ctx, w) => {
				await ctx.db.query(
					`WITH a AS (
					   INSERT INTO artifact (id, kind, title, url, created_by)
					   SELECT gen_random_uuid(), 'other', $2, $3, 'zernio' FROM content_post
					   WHERE id = $1 AND artifact_id IS NULL RETURNING id)
					 UPDATE content_post p SET artifact_id = a.id, updated_at = now() FROM a WHERE p.id = $1`,
					[w.post, `${w.platform} post`, w.url]
				);
			}
		}
	}
});
