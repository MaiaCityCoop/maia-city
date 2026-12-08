// I-146: the one way Maia City sends mail, always through a named flow (./flows). Postmark's official client where a server token is
// set (live and next, put there by CI at deploy); everywhere else an in-process outbox that never
// leaves the process, which tests read. Templates are code (./templates). Never logs an address
// or a body.
import { ServerClient } from 'postmark';
import { config } from '../config';
import { FLOWS, type FlowName, type FlowValues } from './flows';
import { templates, type TemplateName, type Templates } from './templates';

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

export async function sendMail<F extends FlowName>(
	to: string,
	flowName: F,
	values: FlowValues<F>
): Promise<void> {
	const flow = FLOWS[flowName];
	const template = flow.template as TemplateName;
	const { subject, text } = render(template, values as never);
	const token = config.mail.serverToken;
	if (!token) {
		box.push({ to, flow: flowName, template, subject, text });
		return;
	}
	client ??= new ServerClient(token);
	await client.sendEmail({
		From: config.mail.from,
		To: to,
		Subject: subject,
		TextBody: text,
		MessageStream: flow.stream,
		Tag: flowName,
		TrackOpens: false
	});
}
