import * as z from 'zod';
import { defineOp, OpError } from './registry';

const MAX_UPLOAD = 5 * 1024 * 1024;

export const storageOps = [
	defineOp({
		name: 'storage.test_upload',
		kind: 'mutation',
		role: 'admin',
		description:
			"Store a test file (base64, max 5 MB) in this environment's bucket and return a 60-second download link. Proves storage works end to end.",
		input: z.object({
			name: z.string().min(1).max(200),
			contentType: z.string().max(100).default('application/octet-stream'),
			base64: z.string()
		}),
		run: async (ctx, { name, contentType, base64 }) => {
			const body = Buffer.from(base64, 'base64');
			if (body.length > MAX_UPLOAD) throw new OpError(400, 'too_large');
			const safe = name.replace(/[^\w.\- ]/g, '_').slice(0, 100) || 'file';
			const key = `tests/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}-${safe}`;
			await ctx.files.put(key, new Uint8Array(body), contentType);
			return { key, bytes: body.length, url: await ctx.files.downloadUrl(key, 60) };
		}
	})
];
