// I-146: the one way Maia City sends mail, always through a named flow (./flows). Postmark's official client where a server token is
// set (live and next, put there by CI at deploy); everywhere else an in-process outbox that never
// leaves the process, which tests read. Templates are code (./templates). Never logs an address
// or a body. I-148: every mail sent is also kept in this environment's mail_message, its
// one-time code redacted where config.mail.keepCodes is off (live).
import { ServerClient } from 'postmark';
import { getAdapters } from '../adapters';
import { config } from '../config';
import { recordSent, type OutMail } from '../ops/mail';
import { FLOWS, type FlowName, type FlowValues } from './flows';
import { templates, type TemplateName, type Templates } from './templates';
import { credential } from '../services';

export type Sent = {
	to: string;
	flow: FlowName;
	template: TemplateName;
	subject: string;
	text: string;
};

const box: Sent[] = [];
let client: ServerClient | null = null;

/** What was sent without Postmark (tests, local), oldest first. */
export const outbox = () => box;

/** Renders a template with values (also the previews of the Automations view). */
export const render = <K extends TemplateName>(template: K, values: Templates[K]) =>
	templates[template](values);

/** The copy kept in the inbox: the same template, its one-time code replaced unless kept. */
export function storedCopy(
	template: TemplateName,
	values: Record<string, unknown>,
	keepCodes: boolean
) {
	if (keepCodes || !('otp' in values)) return render(template, values as never);
	return render(template, { ...values, otp: '[code redacted]' } as never);
}

export async function sendMail<F extends FlowName>(
	to: string,
	flowName: F,
	values: FlowValues<F>,
	opts: { userId?: string | null } = {}
): Promise<void> {
	const flow = FLOWS[flowName];
	const template = flow.template as TemplateName;
	const { subject, text } = render(template, values as never);
	const copy = storedCopy(template, values as Record<string, unknown>, config.mail.keepCodes);
	const keep = (status: OutMail['status'], postmarkId: string | null = null) =>
		recordSent(getAdapters().db, {
			stream: flow.stream,
			from: config.mail.from,
			to,
			subject: copy.subject,
			text: copy.text,
			flow: flowName,
			template,
			userId: opts.userId ?? null,
			postmarkId,
			status
		});
	const token = credential('postmark');
	if (!token) {
		box.push({ to, flow: flowName, template, subject, text });
		await keep('local');
		return;
	}
	client ??= new ServerClient(token);
	const sent = await client
		.sendEmail({
			From: config.mail.from,
			To: to,
			Subject: subject,
			TextBody: text,
			MessageStream: flow.stream,
			Tag: flowName,
			TrackOpens: false
		})
		.catch(async (e) => {
			await keep('failed');
			throw e;
		});
	await keep('sent', sent.MessageID);
}
