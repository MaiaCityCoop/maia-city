// The outbox's mail adapter (I-262): one mail of a flow, sent once by Postmark (or kept in the
// process where no token is set); its answer carries Postmark's id.
import type { MailWrite } from '../mail';
import { adapter } from './adapter';

export const postmark = adapter<{ kind: 'mail'; mail: MailWrite }>({
	// Postmark allows far more; this only keeps a loop from mailing thousands.
	budget: { perMinute: 120, perHour: 2000 },
	kinds: {
		mail: {
			key: (w) => `mail:${w.mail.id}`,
			// Loaded at call time: the mail flows' actors import the actor core, which derives its
			// adapters from these files, so a static import would close an import cycle.
			deliver: async (_ctx, w) => (await import('../mail')).deliverMail(w.mail)
		}
	}
});
