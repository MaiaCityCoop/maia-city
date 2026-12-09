// I-148: every mail Maia City sends or receives lands in this environment's Postgres, and only
// admins read it. The mail module records what it sends (recordSent); the Postmark webhook route
// stores events (applyMailEvent) and inbound mail (storeInbound). mail.list and mail.get are a
// person admin's alone: no traveler, no citizen and no agent token reads anyone's mail.
import * as z from 'zod';
import type { Database } from '../adapters';
import { tx } from './brain-store';
import { defineOp, OpError, type OpContext } from './registry';

export type OutMail = {
	stream: string;
	from: string;
	to: string;
	subject: string;
	text: string;
	flow: string;
	template: string;
	userId: string | null;
	postmarkId: string | null;
	status: 'local' | 'sent' | 'failed';
};

/** Keeps one outbound mail, as the mail module stored it (codes already redacted there). */
export async function recordSent(db: Database, m: OutMail) {
	await db.query(
		`INSERT INTO mail_message (direction, stream, from_address, to_address, subject, text_body,
		   flow, template, user_id, postmark_id, status)
		 VALUES ('out', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		[
			m.stream,
			m.from,
			m.to,
			m.subject,
			m.text,
			m.flow,
			m.template,
			m.userId,
			m.postmarkId,
			m.status
		]
	);
}

/** What a Postmark event does to its message's status; events not listed only get stored. */
const STATUS: Record<string, string> = {
	Delivery: 'delivered',
	Open: 'opened',
	Click: 'clicked',
	Bounce: 'bounced',
	SpamComplaint: 'spam'
};
/** A status only moves forward; a bounce, a complaint or an unsubscribe always wins. */
const RANK: Record<string, number> = {
	local: 0,
	sent: 0,
	failed: 0,
	delivered: 1,
	opened: 2,
	clicked: 3,
	bounced: 9,
	spam: 9,
	unsubscribed: 9
};

/** The fields of Postmark's event payloads this module reads, checked at the door (I-244). */
export const postmarkEvent = z.object({
	RecordType: z.string().nullish(),
	MessageID: z.string().nullish(),
	ID: z.union([z.number(), z.string()]).nullish(),
	Recipient: z.string().nullish(),
	Email: z.string().nullish(),
	Type: z.string().nullish(),
	Description: z.string().nullish(),
	OriginalLink: z.string().nullish(),
	SuppressSending: z.boolean().nullish(),
	DeliveredAt: z.string().nullish(),
	BouncedAt: z.string().nullish(),
	ReceivedAt: z.string().nullish(),
	ChangedAt: z.string().nullish()
});
export type PostmarkEvent = z.infer<typeof postmarkEvent>;

const timeOf = (e: PostmarkEvent) => e.DeliveredAt ?? e.BouncedAt ?? e.ReceivedAt ?? e.ChangedAt;

/** The status an event moves its message to, or null when it leaves the status alone. */
function statusOf(e: PostmarkEvent) {
	if (e.RecordType === 'SubscriptionChange') return e.SuppressSending ? 'unsubscribed' : null;
	return STATUS[e.RecordType ?? ''] ?? null;
}

/** Applies one Postmark event once: a retry of the same record claims the same key. */
export async function applyMailEvent(ctx: OpContext, e: PostmarkEvent) {
	if (!e.RecordType || !e.MessageID) return { applied: false };
	const at = timeOf(e) ?? null;
	const key = [e.RecordType, e.MessageID, e.ID ?? '', at ?? ''].join(':');
	const detail = {
		recipient: e.Recipient ?? e.Email ?? null,
		type: e.Type ?? null,
		description: e.Description ?? null,
		link: e.OriginalLink ?? null
	};
	return tx(ctx, async (q) => {
		const claimed = await q(
			`INSERT INTO mail_event (key, postmark_id, type, at, detail) VALUES ($1, $2, $3, $4, $5)
			 ON CONFLICT (key) DO NOTHING RETURNING key`,
			[key, e.MessageID, e.RecordType, at, JSON.stringify(detail)]
		);
		if (!claimed.length) return { applied: false };
		const next = statusOf(e);
		if (!next) return { applied: true };
		const [m] = await q<{ status: string }>(
			`SELECT status FROM mail_message WHERE postmark_id = $1 FOR UPDATE`,
			[e.MessageID]
		);
		if (m && (RANK[next] ?? 0) > (RANK[m.status] ?? 0))
			await q(`UPDATE mail_message SET status = $2, updated_at = now() WHERE postmark_id = $1`, [
				e.MessageID,
				next
			]);
		return { applied: true };
	});
}

/** The fields of Postmark's inbound payload this module keeps, checked at the door (I-244). */
export const postmarkInbound = z.object({
	MessageID: z.string().nullish(),
	From: z.string().nullish(),
	To: z.string().nullish(),
	OriginalRecipient: z.string().nullish(),
	Subject: z.string().nullish(),
	TextBody: z.string().nullish(),
	HtmlBody: z.string().nullish(),
	MessageStream: z.string().nullish(),
	Attachments: z
		.array(
			z.object({
				Name: z.string().nullish(),
				ContentType: z.string().nullish(),
				ContentLength: z.number().nullish()
			})
		)
		.nullish()
});
export type PostmarkInbound = z.infer<typeof postmarkInbound>;

/** Stores one inbound mail once (by Postmark's MessageID); attachments as metadata only. */
export async function storeInbound(ctx: OpContext, m: PostmarkInbound) {
	if (!m.MessageID) return { stored: false };
	const attachments = (m.Attachments ?? []).map((a) => ({
		name: a.Name ?? '',
		type: a.ContentType ?? '',
		size: a.ContentLength ?? 0
	}));
	const rows = await ctx.db.query(
		`INSERT INTO mail_message (direction, stream, from_address, to_address, subject, text_body,
		   html_body, postmark_id, status, attachments)
		 VALUES ('in', $1, $2, $3, $4, $5, $6, $7, 'received', $8)
		 ON CONFLICT (postmark_id) DO NOTHING RETURNING id`,
		[
			m.MessageStream ?? 'inbound',
			m.From ?? '',
			m.OriginalRecipient || m.To || '',
			m.Subject ?? '',
			m.TextBody ?? '',
			m.HtmlBody ?? null,
			m.MessageID,
			JSON.stringify(attachments)
		]
	);
	return { stored: rows.length > 0 };
}

const iso = (t: string | Date | null) => (t instanceof Date ? t.toISOString() : t);

type Row = Record<string, unknown> & { created_at: string | Date; updated_at?: string | Date };
const dated = <R extends Row>(r: R) => ({
	...r,
	created_at: iso(r.created_at),
	...(r.updated_at !== undefined && { updated_at: iso(r.updated_at) })
});

export const mailOps = [
	defineOp({
		name: 'mail.list',
		kind: 'query',
		description:
			'Every mail this environment sent or received, newest first: direction, from, to, subject, flow and status (admins only, never agents).',
		input: z.object({
			direction: z.enum(['in', 'out']).optional(),
			limit: z.number().int().min(1).max(200).default(100)
		}),
		run: async (ctx, i) => {
			const rows = await ctx.db.query<Row>(
				`SELECT id, direction, stream, from_address AS "from", to_address AS "to", subject, flow,
				   status, created_at
				 FROM mail_message WHERE ($1::text IS NULL OR direction = $1)
				 ORDER BY created_at DESC, id LIMIT $2`,
				[i.direction ?? null, i.limit]
			);
			return { mails: rows.map(dated) };
		}
	}),
	defineOp({
		name: 'mail.get',
		kind: 'query',
		description:
			'One mail whole: its text, HTML, attachments (metadata only) and the Postmark events on it (admins only, never agents).',
		input: z.object({ id: z.uuid() }),
		run: async (ctx, i) => {
			const [m] = await ctx.db.query<Row & { postmark_id: string | null }>(
				`SELECT id, direction, stream, from_address AS "from", to_address AS "to", subject,
				   text_body AS text, html_body AS html, flow, template, user_id, postmark_id, status,
				   attachments, created_at, updated_at
				 FROM mail_message WHERE id = $1`,
				[i.id]
			);
			if (!m) throw new OpError(404, 'not_found');
			const events = m.postmark_id
				? await ctx.db.query<{ type: string; at: string | Date | null; detail: unknown }>(
						`SELECT type, at, detail FROM mail_event WHERE postmark_id = $1
						 ORDER BY at NULLS LAST, received_at`,
						[m.postmark_id]
					)
				: [];
			return { ...dated(m), events: events.map((e) => ({ ...e, at: iso(e.at) })) };
		}
	})
];
