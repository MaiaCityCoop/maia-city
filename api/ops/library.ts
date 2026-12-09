// The admin dashboard and the resource library: every resource, whether a blob we
// store or a link elsewhere, read the same way.
import * as z from 'zod';
import { columnOf, COLUMNS, type Column, type PostState } from '../../src/lib/content';
import { resourceGroup, type ResourceGroup } from '../../src/lib/resource-group';
import { extract, plan } from '../extract/ingest';
import { accountFor, AUTHORS_OF } from './identities';
import { NetError } from '../extract/net';
import {
	intentId,
	intentKey,
	link,
	newResourceKind,
	RECORDS,
	resourceKind,
	storeBlob,
	type Write
} from './intents';
import { defineOp, OpError, type OpContext } from './registry';
import { offsetOf, paged, PAGING } from './page';

const TXID = 'pg_current_xact_id()::text AS txid';
const MAX_TEXT = 256 * 1024;
const uuid = z.uuid();

/** Blob content types whose bytes are shown as text. */
const isText = (type: string) =>
	/^text\//.test(type) || /json|markdown|xml|yaml|toml|javascript|typescript|svg/.test(type);

const RESOURCE_COLUMNS = `s.id, s.kind, s.title, s.note, s.url, s.locator, s.blob_hash, s.target_id, s.created_at,
	s.subtype, s.description, s.summary, s.source_hash, s.thumbnail_hash, s.meta, s.status,
	b.size::int AS blob_size, b.content_type AS blob_type,
	(SELECT count(*)::int FROM ref r WHERE r.to_id = s.id AND r.rel = 'resource') AS refs,
	(SELECT 'I-' || i.seq FROM intent i WHERE i.id = s.target_id) AS target_name`;
/** I-88: a referenced record (intent, gate) is listed as itself, not as a copied resource row. */
const REFERENCED_RECORDS = `SELECT k.id, k.kind, k.title, '' AS note, NULL AS url, NULL AS locator,
	NULL AS blob_hash, k.id AS target_id, k.created_at, NULL::text AS subtype, NULL::text AS description,
	NULL::text AS summary, NULL::text AS source_hash, NULL::text AS thumbnail_hash, '{}'::jsonb AS meta,
	'ready' AS status, NULL::int AS blob_size, NULL::text AS blob_type,
	(SELECT count(*)::int FROM ref r WHERE r.to_id = k.id AND r.rel = 'resource') AS refs, k.name AS target_name
	FROM (${RECORDS}) k WHERE EXISTS (SELECT 1 FROM ref r WHERE r.to_id = k.id AND r.rel = 'resource')`;

/** I-169: a 60-second link to each row's thumbnail, for the browser to show it. */
async function withThumbnails<R extends { thumbnail_hash?: string | null }>(
	ctx: OpContext,
	rows: R[]
): Promise<(R & { thumbnail_url: string | null })[]> {
	return Promise.all(
		rows.map(async (r) => ({
			...r,
			thumbnail_url: r.thumbnail_hash
				? await ctx.files.downloadUrl(`blobs/${r.thumbnail_hash}`, 60)
				: null
		}))
	);
}

const utf8 = (text: string) => new TextEncoder().encode(text);

export const libraryOps = [
	defineOp({
		name: 'dashboard.summary',
		kind: 'query',
		description:
			'Counts for the admin dashboard: intents per state, resources by what they point at (file, link, intent: the groups of the Resources page), trace records, gates, and stories by column with the posts that are live (I-139).',
		input: z.object({}),
		run: async (ctx) => {
			const [intents, resources, [totals], stories, [live]] = await Promise.all([
				ctx.db.query<{ state: string; n: number }>(
					'SELECT state, count(*)::int AS n FROM intent GROUP BY state'
				),
				// I-75: grouped by the Resources page's own rule; stored blobs that are no resource
				// (gate sources, run logs) are not counted.
				ctx.db.query<{
					blob_hash: string | null;
					url: string | null;
					target_id: string | null;
					n: number;
				}>(
					`SELECT CASE WHEN blob_hash IS NULL THEN NULL ELSE 'x' END AS blob_hash,
					        CASE WHEN url IS NULL THEN NULL ELSE 'x' END AS url,
					        CASE WHEN target_id IS NULL THEN NULL ELSE 'x' END AS target_id, count(*)::int AS n
					 FROM (SELECT blob_hash, url, target_id FROM resource
					       UNION ALL SELECT blob_hash, url, target_id FROM (${REFERENCED_RECORDS}) k) s
					 GROUP BY 1, 2, 3`
				),
				ctx.db.query<{ trace: number; gates: number }>(
					`SELECT (SELECT count(*)::int FROM trace) AS trace, (SELECT count(*)::int FROM gate) AS gates`
				),
				// I-139: each story's post states, for the column it sits in (src/lib/content.ts).
				ctx.db.query<{ states: PostState[] }>(
					`SELECT coalesce(array_agg(p.state) FILTER (WHERE p.state IS NOT NULL), '{}') AS states
					 FROM content_story s LEFT JOIN content_post p ON p.story_id = s.id GROUP BY s.id`
				),
				ctx.db.query<{ posted: number }>(
					`SELECT count(*)::int AS posted FROM content_post WHERE state = 'posted'`
				)
			]);
			const columns = Object.fromEntries(COLUMNS.map((c) => [c, 0])) as Record<Column, number>;
			for (const { states } of stories) columns[columnOf(states).column]++;
			const byGroup: Record<ResourceGroup, number> = { file: 0, link: 0, intent: 0 };
			for (const r of resources) byGroup[resourceGroup(r)] += r.n;
			return {
				intents: Object.fromEntries(intents.map((r) => [r.state, r.n])),
				resources: byGroup,
				stories: { columns, posted: live.posted },
				...totals
			};
		}
	}),
	defineOp({
		name: 'resource.library',
		kind: 'query',
		description:
			'Every resource, newest first, with its blob size and type and how many things reference it. Filter by kind. A referenced intent or gate is listed as itself (target_name I-n or G-n), never as a copy (I-88).' +
			PAGING(1000),
		input: z.object({ kind: resourceKind.optional(), ...paged(1000, 1000) }),
		run: async (ctx, { kind, limit, cursor }) =>
			withThumbnails(
				ctx,
				await ctx.db.query<{ thumbnail_hash: string | null }>(
					`SELECT * FROM (SELECT ${RESOURCE_COLUMNS} FROM resource s LEFT JOIN blob b ON b.hash = s.blob_hash
					               UNION ALL ${REFERENCED_RECORDS}) s
					 WHERE $1::text IS NULL OR s.kind = $1 ORDER BY s.created_at DESC, s.id DESC LIMIT $2 OFFSET $3`,
					[kind ?? null, limit, offsetOf(cursor)]
				)
			)
	}),
	defineOp({
		name: 'resource.get',
		kind: 'query',
		description:
			'One resource with its authors (each account it came from and the identity behind it, I-189) and what references it: intents that list it, and trace records that rest on it (with their intents).',
		input: z.object({ id: uuid }),
		run: async (ctx, { id }) => {
			const [found] = await ctx.db.query<{ thumbnail_hash: string | null }>(
				`SELECT ${RESOURCE_COLUMNS} FROM resource s LEFT JOIN blob b ON b.hash = s.blob_hash WHERE s.id = $1`,
				[id]
			);
			if (!found) throw new OpError(404, 'not_found');
			const [resource] = await withThumbnails(ctx, [found]);
			const [intents, trace, authors] = await Promise.all([
				ctx.db.query(
					`SELECT i.id, 'I-' || i.seq AS name, i.title, i.state FROM ref r JOIN intent i ON i.id = r.from_id
					 WHERE r.to_id = $1 AND r.rel = 'resource' ORDER BY i.seq`,
					[id]
				),
				ctx.db.query(
					`SELECT t.id, t.kind, t.title, t.at,
					        (SELECT 'I-' || i.seq FROM ref a JOIN intent i ON i.id = a.to_id
					          WHERE a.from_id = t.id AND a.rel = 'about' LIMIT 1) AS intent
					 FROM ref r JOIN trace t ON t.id = r.from_id
					 WHERE r.to_id = $1 AND r.rel = 'resource' ORDER BY t.at DESC, t.seq DESC`,
					[id]
				),
				ctx.db.query(AUTHORS_OF, [id])
			]);
			return { ...resource, authors, referenced_by: { intents, trace } };
		}
	}),
	defineOp({
		name: 'resource.ingest',
		kind: 'mutation',
		description:
			"Add any http(s) link as a resource, read from the source (I-169): use it for every link instead of resource.add. It keeps the original's title, a description of at most 3 sentences, a summary (an overview, then the key points as bullets), the original text (a YouTube transcript, a page's text; read it with blob.text on source_hash) and the thumbnail; the account the source credits (a YouTube channel, the site) becomes its author, an identity (I-189). subtype names the source (youtube, web); status partial means the original could not be read (a video without captions). A link ingested before is returned as it is (deduped: true); refresh: true reads it again. intent links it there.",
		input: z.object({
			url: z
				.url()
				.regex(/^https?:\/\//)
				.max(2000),
			intent: intentKey.optional(),
			refresh: z.boolean().optional()
		}),
		run: async (ctx, { url, intent, refresh }) => {
			const p = plan(url);
			const owner = intent !== undefined ? await intentId(ctx, intent) : null;
			const [known] = await ctx.db.query<{ id: string }>(
				'SELECT id FROM resource WHERE url = $1 AND subtype IS NOT NULL',
				[p.url]
			);
			if (known && !refresh) {
				const txid = owner ? await link(ctx, owner, 'resource', known.id) : undefined;
				const [r] = await ctx.db.query(
					`SELECT id, kind, subtype, title, description, summary, status FROM resource WHERE id = $1`,
					[known.id]
				);
				return { ...r, txid, deduped: true };
			}
			const got = await extract(p).catch((e) => {
				if (e instanceof NetError) throw new OpError(400, e.message);
				throw e;
			});
			const source = got.source
				? await storeBlob(ctx, utf8(got.source.text), 'text/markdown; charset=utf-8')
				: null;
			const thumbnail = got.thumbnail
				? await storeBlob(ctx, got.thumbnail.bytes, got.thumbnail.type)
				: null;
			const values = [
				known?.id ?? crypto.randomUUID(),
				got.kind,
				got.title,
				p.url,
				got.subtype,
				got.description,
				got.summary,
				source,
				thumbnail,
				JSON.stringify(got.meta),
				got.status,
				ctx.user.id
			];
			const [w] = await ctx.db.query<Write>(
				`INSERT INTO resource (id, kind, title, url, subtype, description, summary, source_hash,
				                       thumbnail_hash, meta, status, created_by)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
				 ON CONFLICT (id) DO UPDATE SET kind = $2, title = $3, subtype = $5, description = $6,
				   summary = $7, source_hash = $8, thumbnail_hash = $9, meta = $10, status = $11
				 RETURNING id, ${TXID}`,
				values
			);
			// I-189: the accounts the source credits are its authors, in order, unless a person set
			// the authors already (a refresh never overwrites them).
			const [authored] = await ctx.db.query(
				`SELECT 1 FROM ref WHERE from_id = $1 AND rel = 'author' LIMIT 1`,
				[w.id]
			);
			if (!authored)
				for (const by of got.by) {
					const account = await accountFor(ctx, by.url, by.name, 'ingest');
					if (account) await link(ctx, w.id, 'author', account.id);
				}
			const txid = owner ? await link(ctx, owner, 'resource', w.id) : w.txid;
			const { kind, subtype, title, description, summary, status } = got;
			return { id: w.id, txid, kind, subtype, title, description, summary, status, deduped: false };
		}
	}),
	defineOp({
		name: 'resource.update',
		kind: 'mutation',
		description:
			"Correct a resource's title, note or kind. Its target (url, locator, blob, intent) never changes: add a new resource instead.",
		input: z.object({
			id: uuid,
			title: z.string().trim().min(1).max(200).optional(),
			note: z.string().max(1000).optional(),
			kind: newResourceKind.optional()
		}),
		run: async (ctx, i) => {
			const [w] = await ctx.db.query<Write>(
				`UPDATE resource SET title = coalesce($2, title), note = coalesce($3, note), kind = coalesce($4, kind)
				 WHERE id = $1 RETURNING id, ${TXID}`,
				[i.id, i.title ?? null, i.note ?? null, i.kind ?? null]
			);
			if (!w) throw new OpError(404, 'not_found');
			return w;
		}
	}),
	defineOp({
		name: 'blob.text',
		kind: 'query',
		description: 'The contents of a text blob (Markdown, text, JSON, code; up to 256 KB), by hash.',
		input: z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) }),
		run: async (ctx, { hash }) => {
			const [b] = await ctx.db.query<{ size: string; content_type: string }>(
				'SELECT size, content_type FROM blob WHERE hash = $1',
				[hash]
			);
			if (!b) throw new OpError(404, 'not_found');
			if (!isText(b.content_type) || Number(b.size) > MAX_TEXT) throw new OpError(400, 'not_text');
			const bytes = await ctx.files.get(`blobs/${hash}`);
			if (!bytes) throw new OpError(404, 'not_found');
			return { hash, content_type: b.content_type, text: new TextDecoder().decode(bytes) };
		}
	})
];
