// I-284: the one place an image artifact gets its thumbnail: when it is added (attach, in
// api/ops/intents.ts), and by the backfill pass (/jobs/thumbnails) for images stored before.
import type { OpContext } from '../ops/registry';
import { storeBlob } from '../ops/blob-store';
import { makeThumbnail } from './thumbnail';

/**
 * The thumbnail blob of a stored image: one another artifact of the same bytes already has, a
 * new one, or the image itself when it is already smaller than a thumbnail would be. Null for a blob that is no image or cannot be read; never throws.
 */
export async function thumbnailFor(ctx: OpContext, blobHash: string): Promise<string | null> {
	try {
		const [blob] = await ctx.db.query<{ content_type: string; known: string | null }>(
			`SELECT b.content_type,
			        (SELECT a.thumbnail_hash FROM artifact a
			          WHERE a.blob_hash = b.hash AND a.thumbnail_hash IS NOT NULL LIMIT 1) AS known
			 FROM blob b WHERE b.hash = $1`,
			[blobHash]
		);
		if (!blob?.content_type.startsWith('image/')) return null;
		if (blob.known) return blob.known;
		const bytes = await ctx.files.get(`blobs/${blobHash}`);
		const thumb = bytes && (await makeThumbnail(bytes, blob.content_type));
		if (!thumb) return null;
		// a small original is its own thumbnail: a smaller picture than it cannot be made
		return thumb.bytes.length < bytes.length
			? await storeBlob(ctx, thumb.bytes, thumb.type)
			: blobHash;
	} catch {
		return null;
	}
}

/**
 * Gives image artifacts stored without a thumbnail theirs, oldest first, until `budgetMs` is spent.
 * One that cannot be read is marked (meta.thumbnail = 'none') so it is not tried again. Counts out.
 */
export async function backfillThumbnails(ctx: OpContext, { budgetMs = 20_000, limit = 50 } = {}) {
	const started = Date.now();
	const rows = await ctx.db.query<{ id: string; blob_hash: string }>(
		`SELECT a.id, a.blob_hash FROM artifact a JOIN blob b ON b.hash = a.blob_hash
		 WHERE a.thumbnail_hash IS NULL AND b.content_type LIKE 'image/%'
		   AND coalesce(a.meta->>'thumbnail', '') <> 'none'
		 ORDER BY a.created_at, a.id LIMIT $1`,
		[limit]
	);
	const done: { id: string; thumb: string | null }[] = [];
	for (const r of rows) {
		if (Date.now() - started > budgetMs) break;
		done.push({ id: r.id, thumb: await thumbnailFor(ctx, r.blob_hash) });
	}
	await ctx.db.query(
		`UPDATE artifact a
		 SET thumbnail_hash = u.thumb,
		     meta = CASE WHEN u.thumb IS NULL THEN a.meta || '{"thumbnail":"none"}' ELSE a.meta END
		 FROM unnest($1::uuid[], $2::text[]) AS u(id, thumb) WHERE a.id = u.id`,
		[done.map((d) => d.id), done.map((d) => d.thumb)]
	);
	const made = done.filter((d) => d.thumb).length;
	const none = done.length - made;
	return { made, none, left: rows.length - made - none };
}
