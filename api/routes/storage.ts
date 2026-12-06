import { Hono } from 'hono';
import type { AppEnv } from '../identity';
import { runOp } from '../ops';

export const storage = new Hono<AppEnv>().post('/test-upload', async (c) => {
	const file = (await c.req.formData().catch(() => null))?.get('file');
	if (!(file instanceof File)) return c.json({ error: 'file_required' }, 400);
	const input = {
		name: file.name,
		contentType: file.type || 'application/octet-stream',
		base64: Buffer.from(await file.arrayBuffer()).toString('base64')
	};
	return c.json(await runOp('storage.test_upload', input, c.get('user')));
});
