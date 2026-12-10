// The outbox's evals adapter (I-223): one play of the rule evals through avenMAIA's model, which
// only live holds the key of. The rule-evals actor sends one at a time, so a run stops at its
// token budget; a play can outlast a drain's lease, and the actor counts a play answered twice once.
import type { Play } from '../evals';
import { adapter } from './adapter';

export const evals = adapter<{ kind: 'play'; play: Play }>({
	budget: { perMinute: 1, perHour: 60 },
	reachable: async () => !!(await import('../ai')).getAiGateway(),
	needs: "the AI gateway's key",
	kinds: {
		play: {
			key: (w) => `play:${w.play.id}`,
			deliver: async (_ctx, w) => {
				const [{ getAiGateway }, { playOne, SET }] = await Promise.all([
					import('../ai'),
					import('../evals')
				]);
				return playOne(getAiGateway()!, SET, w.play);
			}
		}
	}
});
