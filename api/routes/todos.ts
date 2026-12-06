import { Hono } from 'hono';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { pool } from '../db';
import { config } from '../config';
import { realtime, boardQuery } from '../realtime';
import type { AppEnv } from '../identity';

const STATUSES = new Set(['todo', 'doing', 'done']);
const MAX_UPLOAD = 5 * 1024 * 1024;
const s3 = new S3Client({ forcePathStyle: true });

const txid = 'pg_current_xact_id()::text AS txid';

function cleanTitle(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	const t = v.trim().slice(0, 200);
	return t || null;
}

export const todos = new Hono<AppEnv>()
	// Read: any signed-in user → a sealed live query for the board.
	.post('/live', async (c) => c.json(await realtime.seal({ query: boardQuery() })))

	.get('/:id/attachment', async (c) => {
		const { rows } = await pool.query<{ attachment_key: string | null }>(
			'SELECT attachment_key FROM todo WHERE id = $1',
			[c.req.param('id')]
		);
		const key = rows[0]?.attachment_key;
		if (!key) return c.json({ error: 'not_found' }, 404);
		const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: config.bucket, Key: key }), {
			expiresIn: 60
		});
		return c.json({ url });
	})

	// Everything below: admin only.
	.use('*', async (c, next) => {
		if (c.req.method === 'GET' || c.req.path.endsWith('/live')) return next();
		if (c.get('user').role !== 'admin') return c.json({ error: 'forbidden' }, 403);
		return next();
	})

	.post('/', async (c) => {
		const body = await c.req.json().catch(() => ({}));
		const title = cleanTitle(body.title);
		if (!title) return c.json({ error: 'title_required' }, 400);
		const id = typeof body.id === 'string' ? body.id : crypto.randomUUID();
		const { rows } = await pool.query(
			`INSERT INTO todo (id, title, status, position, created_by)
			 VALUES ($1::uuid, $2, 'todo', (SELECT coalesce(max(position), 0) + 1 FROM todo), $3)
			 RETURNING id, ${txid}`,
			[id, title, c.get('user').id]
		);
		return c.json(rows[0], 201);
	})

	.patch('/:id', async (c) => {
		const body = await c.req.json().catch(() => ({}));
		const title = body.title === undefined ? null : cleanTitle(body.title);
		if (body.title !== undefined && !title) return c.json({ error: 'title_required' }, 400);
		const status = body.status === undefined ? null : String(body.status);
		if (status && !STATUSES.has(status)) return c.json({ error: 'bad_status' }, 400);
		const position = typeof body.position === 'number' ? body.position : null;
		const { rows } = await pool.query(
			`UPDATE todo SET title = coalesce($2, title), status = coalesce($3, status),
			   position = coalesce($4, position), updated_at = now()
			 WHERE id = $1 RETURNING id, ${txid}`,
			[c.req.param('id'), title, status, position]
		);
		return rows[0] ? c.json(rows[0]) : c.json({ error: 'not_found' }, 404);
	})

	.delete('/:id', async (c) => {
		const { rows } = await pool.query(`DELETE FROM todo WHERE id = $1 RETURNING id, ${txid}`, [
			c.req.param('id')
		]);
		return rows[0] ? c.json(rows[0]) : c.json({ error: 'not_found' }, 404);
	})

	.put('/:id/attachment', async (c) => {
		const form = await c.req.formData().catch(() => null);
		const file = form?.get('file');
		if (!(file instanceof File)) return c.json({ error: 'file_required' }, 400);
		if (file.size > MAX_UPLOAD) return c.json({ error: 'too_large' }, 413);
		const id = c.req.param('id');
		const name = file.name.replace(/[^\w.\- ]/g, '_').slice(0, 100) || 'file';
		const key = `todos/${id}/${crypto.randomUUID()}-${name}`;
		await s3.send(
			new PutObjectCommand({
				Bucket: config.bucket,
				Key: key,
				Body: new Uint8Array(await file.arrayBuffer()),
				ContentType: file.type || 'application/octet-stream'
			})
		);
		const { rows } = await pool.query(
			`UPDATE todo SET attachment_key = $2, attachment_name = $3, updated_at = now()
			 WHERE id = $1 RETURNING id, ${txid}`,
			[id, key, name]
		);
		return rows[0] ? c.json(rows[0]) : c.json({ error: 'not_found' }, 404);
	});
