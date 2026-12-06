// Thin HTTP layer over the ops registry; the browser app uses these.
import { Hono } from 'hono';
import type { AppEnv } from '../identity';
import { runOp } from '../ops';

export const todos = new Hono<AppEnv>()
	.post('/live', async (c) => c.json(await runOp('board.live', {}, c.get('user'))))
	.get('/', async (c) => c.json(await runOp('board.list', {}, c.get('user'))))
	.post('/', async (c) =>
		c.json(await runOp('card.create', await body(c.req.raw), c.get('user')), 201)
	)
	.patch('/:id', async (c) =>
		c.json(
			await runOp(
				'card.update',
				{ ...(await body(c.req.raw)), id: c.req.param('id') },
				c.get('user')
			)
		)
	)
	.delete('/:id', async (c) =>
		c.json(await runOp('card.delete', { id: c.req.param('id') }, c.get('user')))
	)
	.get('/:id/attachment', async (c) =>
		c.json(await runOp('card.attachment_url', { id: c.req.param('id') }, c.get('user')))
	)
	.put('/:id/attachment', async (c) => {
		const file = (await c.req.formData().catch(() => null))?.get('file');
		if (!(file instanceof File)) return c.json({ error: 'file_required' }, 400);
		const input = {
			id: c.req.param('id'),
			name: file.name,
			contentType: file.type || 'application/octet-stream',
			base64: Buffer.from(await file.arrayBuffer()).toString('base64')
		};
		return c.json(await runOp('card.attach', input, c.get('user')));
	});

const body = (req: Request) => req.json().catch(() => ({}));
