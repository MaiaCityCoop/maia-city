// I-146: every mail Maia City sends goes through a named flow, declared here as code: what
// triggers it, its conditions, its delay, its template and stream, and sample values to preview
// it with. The admin Automations view (b54d2d00) draws each flow from this registry as trigger ->
// wait/condition -> mail, with its numbers from the stored mails. No mail is sent outside a flow.
import type { TemplateName, Templates } from './templates';

export type Flow<K extends TemplateName = TemplateName> = {
	/** The event that starts it, in words a view can show. */
	trigger: string;
	/** What must hold for it to send. */
	conditions: string[];
	/** Seconds between the trigger and the mail; 0 sends at once. */
	delay: number;
	template: K;
	/** Postmark message stream. */
	stream: 'outbound';
	sample: Templates[K];
};

const flow = <K extends TemplateName>(f: Flow<K>) => f;

export const FLOWS = {
	'email-code': flow({
		trigger: 'A traveler asks to add an email (emailOTP request-email-change)',
		conditions: ['signed in with a passkey', 'the email is not used by another account'],
		delay: 0,
		template: 'otp',
		stream: 'outbound',
		sample: { otp: '123456' }
	}),
	'level-2': flow({
		trigger: 'This environment first sees the verified email (onboarding.status)',
		conditions: ['the token carries a verified email', 'not mailed before here'],
		delay: 0,
		template: 'level2',
		stream: 'outbound',
		sample: { name: 'Ada' }
	}),
	invite: flow({
		trigger: 'A citizen or an admin invites a person (onboarding.invite)',
		conditions: ['the inviter is a citizen or an admin', 'the invited email is known'],
		delay: 0,
		template: 'invite',
		stream: 'outbound',
		sample: {
			inviter: 'Ada',
			expiresAt: '2026-12-09 12:00 UTC',
			url: 'https://next.maia.city/?v=journey'
		}
	})
} as const;

export type FlowName = keyof typeof FLOWS;
/** The values a flow's template takes. */
export type FlowValues<F extends FlowName> = Templates[(typeof FLOWS)[F]['template']];
