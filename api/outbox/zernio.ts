// The outbox's Zernio adapter (I-264): a post's publish, read, reschedule and cancel, keyed by our
// post id (its Idempotency-Key and externalId); the answer is Zernio's word on the post.
import type { PublishInput } from '../zernio';
import { adapter } from './adapter';

export type ZernioWrite =
	| { kind: 'publish'; post: string; input: PublishInput }
	| { kind: 'read'; post: string; externalId: string }
	| { kind: 'reschedule'; post: string; externalId: string; scheduledFor: string; timezone: string }
	| { kind: 'cancel'; post: string; externalId: string };

const publisher = async () => (await import('../zernio')).getPublisher();

/** One unsent write of each kind per post. */
const byPost = (w: ZernioWrite) => `${w.kind}:${w.post}`;

export const zernio = adapter<ZernioWrite>({
	budget: { perMinute: 30, perHour: 600 },
	// I-399: off live the fake publishes; live has only the real one.
	reachable: async () => (await import('../zernio')).zernioReachable(),
	needs: "Zernio's key",
	kinds: {
		publish: { key: byPost, deliver: async (_ctx, w) => (await publisher()).publish(w.input) },
		read: { key: byPost, deliver: async (_ctx, w) => (await publisher()).read(w.externalId) },
		reschedule: {
			key: byPost,
			deliver: async (_ctx, w) =>
				(await publisher()).reschedule(w.externalId, w.scheduledFor, w.timezone)
		},
		cancel: { key: byPost, deliver: async (_ctx, w) => (await publisher()).cancel(w.externalId) }
	}
});
