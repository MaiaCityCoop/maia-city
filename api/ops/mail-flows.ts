// I-149: the mail flows' one read, drawn in the Flows view (I-263) beside the actor lanes until mail
// runs on actors (I-262). Every mail flow comes from the registry the mail module sends from (api/mail/flows.ts), so the view cannot drift from what runs: its trigger, conditions,
// delay, template and stream, the mail rendered with the flow's sample values, and its numbers
// from mail_message (I-148), whose status Postmark's events roll forward.
import * as z from 'zod';
import { FLOWS } from '../mail/flows';
import { templates, type TemplateName } from '../mail/templates';
import { defineOp } from './registry';
import { pageOf, paged, PAGING } from './page';

type Numbers = {
	flow: string;
	total: number;
	delivered: number;
	opened: number;
	bounced: number;
	failed: number;
	last_sent: string | Date | null;
};

/** The mail a flow sends, rendered with its sample values. */
export function preview(name: keyof typeof FLOWS) {
	const f = FLOWS[name];
	const render = templates[f.template as TemplateName] as (v: unknown) => {
		subject: string;
		text: string;
	};
	return render(f.sample);
}

const ZERO = { total: 0, delivered: 0, opened: 0, bounced: 0, failed: 0, last_sent: null };

export const mailFlowOps = [
	defineOp({
		name: 'mail.flows',
		kind: 'query',
		description:
			'Every mail flow (drawn in the Flows view): its trigger, conditions, delay, template and stream, the mail it sends rendered with sample values, and how its mails went here: sent, delivered, opened, bounced, failed, last sent. Flows change in code (api/mail/flows.ts), never here.' +
			PAGING(50),
		input: z.object(paged(50, 100)),
		run: async (ctx, i) => {
			const rows = await ctx.db.query<Numbers>(
				`SELECT flow, count(*)::int AS total,
				   count(*) FILTER (WHERE status IN ('delivered', 'opened', 'clicked'))::int AS delivered,
				   count(*) FILTER (WHERE status IN ('opened', 'clicked'))::int AS opened,
				   count(*) FILTER (WHERE status IN ('bounced', 'spam'))::int AS bounced,
				   count(*) FILTER (WHERE status = 'failed')::int AS failed,
				   max(created_at) AS last_sent
				 FROM mail_message WHERE direction = 'out' AND flow IS NOT NULL GROUP BY flow`
			);
			const by = new Map(rows.map((r) => [r.flow, r]));
			return {
				flows: pageOf(Object.keys(FLOWS) as (keyof typeof FLOWS)[], i.limit, i.cursor).map(
					(name) => {
						const f = FLOWS[name];
						const { flow: _, ...n } = by.get(name) ?? { flow: name, ...ZERO };
						const last = n.last_sent instanceof Date ? n.last_sent.toISOString() : n.last_sent;
						return {
							name,
							trigger: f.trigger,
							conditions: [...f.conditions],
							delay: f.delay,
							template: f.template,
							stream: f.stream,
							mail: preview(name),
							numbers: { ...n, last_sent: last }
						};
					}
				)
			};
		}
	})
];
