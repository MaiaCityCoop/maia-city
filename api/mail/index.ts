// I-146: the one way Maia City sends mail. Postmark's official client where a server token is
// set (live and next, put there by CI at deploy); everywhere else an in-process outbox that never
// leaves the process, which tests read. Templates are code (./templates). Never logs an address
// or a body.
import { ServerClient } from 'postmark';
import { config } from '../config';
import { templates, type TemplateName, type Templates } from './templates';

export type Sent = { to: string; template: TemplateName; subject: string; text: string };

const box: Sent[] = [];
let client: ServerClient | null = null;

/** What was sent without Postmark (tests, local), oldest first. */
export const outbox = () => box;

export async function sendMail<K extends TemplateName>(
	to: string,
	template: K,
	values: Templates[K]
): Promise<void> {
	const { subject, text } = templates[template](values);
	const token = config.mail.serverToken;
	if (!token) {
		box.push({ to, template, subject, text });
		return;
	}
	client ??= new ServerClient(token);
	await client.sendEmail({
		From: config.mail.from,
		To: to,
		Subject: subject,
		TextBody: text,
		MessageStream: config.mail.stream,
		Tag: template,
		TrackOpens: false
	});
}
