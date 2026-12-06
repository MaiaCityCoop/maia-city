import * as z from 'zod';
import { defineOp, OpError } from './registry';

export type TodoStatus = 'todo' | 'doing' | 'done';
export interface Todo {
	id: string;
	title: string;
	status: TodoStatus;
	position: number;
	attachment_name: string | null;
	created_at: Date;
}

/** Every write returns the id of its transaction, so clients can wait until it has synced. */
const TXID = 'pg_current_xact_id()::text AS txid';
export type Write = { id: string; txid: string };

const BOARD_SQL =
	'SELECT id, title, status, position, attachment_name, created_at FROM todo ORDER BY position, created_at';
const status = z.enum(['todo', 'doing', 'done']);
const title = z.string().trim().min(1).max(200);
const MAX_UPLOAD = 5 * 1024 * 1024;

const one = (rows: Write[]) => {
	if (!rows[0]) throw new OpError(404, 'not_found');
	return rows[0];
};

export const todoOps = [
	defineOp({
		name: 'board.list',
		kind: 'query',
		role: 'traveler',
		description: 'All cards on the board, ordered by position.',
		input: z.object({}),
		run: (ctx) => ctx.db.query<Todo>(BOARD_SQL)
	}),
	defineOp({
		name: 'board.live',
		kind: 'query',
		role: 'traveler',
		mcp: false,
		description: 'A live subscription to the board for the browser.',
		input: z.object({}),
		run: (ctx) => ctx.live.expose({ sql: BOARD_SQL, params: [] })
	}),
	defineOp({
		name: 'card.create',
		kind: 'mutation',
		role: 'admin',
		description: 'Add a card to the end of "todo".',
		input: z.object({ title, id: z.uuid().optional() }),
		run: async (ctx, { title, id }) =>
			one(
				await ctx.db.query<Write>(
					`INSERT INTO todo (id, title, status, position, created_by)
					 VALUES ($1::uuid, $2, 'todo', (SELECT coalesce(max(position), 0) + 1 FROM todo), $3)
					 RETURNING id, ${TXID}`,
					[id ?? crypto.randomUUID(), title, ctx.user.id]
				)
			)
	}),
	defineOp({
		name: 'card.update',
		kind: 'mutation',
		role: 'admin',
		description: 'Rename a card, move it to another column (status) and/or change its position.',
		input: z.object({
			id: z.uuid(),
			title: title.optional(),
			status: status.optional(),
			position: z.number().optional()
		}),
		run: async (ctx, { id, title, status, position }) =>
			one(
				await ctx.db.query<Write>(
					`UPDATE todo SET title = coalesce($2, title), status = coalesce($3, status),
					   position = coalesce($4, position), updated_at = now()
					 WHERE id = $1 RETURNING id, ${TXID}`,
					[id, title ?? null, status ?? null, position ?? null]
				)
			)
	}),
	defineOp({
		name: 'card.delete',
		kind: 'mutation',
		role: 'admin',
		description: 'Delete a card.',
		input: z.object({ id: z.uuid() }),
		run: async (ctx, { id }) =>
			one(await ctx.db.query<Write>(`DELETE FROM todo WHERE id = $1 RETURNING id, ${TXID}`, [id]))
	}),
	defineOp({
		name: 'card.attach',
		kind: 'mutation',
		role: 'admin',
		description: 'Attach a file (base64, max 5 MB) to a card, replacing any previous attachment.',
		input: z.object({
			id: z.uuid(),
			name: z.string().min(1).max(200),
			contentType: z.string().max(100).default('application/octet-stream'),
			base64: z.string()
		}),
		run: async (ctx, { id, name, contentType, base64 }) => {
			const body = Buffer.from(base64, 'base64');
			if (body.length > MAX_UPLOAD) throw new OpError(400, 'too_large');
			const safe = name.replace(/[^\w.\- ]/g, '_').slice(0, 100) || 'file';
			const key = `todos/${id}/${crypto.randomUUID()}-${safe}`;
			await ctx.files.put(key, new Uint8Array(body), contentType);
			return one(
				await ctx.db.query<Write>(
					`UPDATE todo SET attachment_key = $2, attachment_name = $3, updated_at = now()
					 WHERE id = $1 RETURNING id, ${TXID}`,
					[id, key, safe]
				)
			);
		}
	}),
	defineOp({
		name: 'card.attachment_url',
		kind: 'query',
		role: 'traveler',
		description: "A 60-second download link for a card's attachment.",
		input: z.object({ id: z.uuid() }),
		run: async (ctx, { id }) => {
			const [row] = await ctx.db.query<{ attachment_key: string | null }>(
				'SELECT attachment_key FROM todo WHERE id = $1',
				[id]
			);
			if (!row?.attachment_key) throw new OpError(404, 'not_found');
			return { url: await ctx.files.downloadUrl(row.attachment_key, 60) };
		}
	})
];
