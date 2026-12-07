// The worker's view of the board (I-36): which intents are free to take. A delegated intent
// with an open PR stays in working and delegated after its worker releases it, so it is left
// out: the PR is its work now, and a worker moves on to the next intent.
import type { ReadyIntent } from '../types';

export type ListedIntent = ReadyIntent & {
	claim_agent: string | null;
	delegate_to?: string | null;
	pr_number?: number | null;
	/** I-49: the question it waits on a person for; workers leave it alone. */
	needs_decision?: string | null;
};

/** Free intents split into delegated (for workers) and ready (defined, for Take). */
export function boardOf(list: ListedIntent[]) {
	const free = list.filter(
		(i) =>
			['idea', 'defined', 'working'].includes(i.state) &&
			!i.claim_agent &&
			!i.pr_number &&
			!i.needs_decision
	);
	return {
		delegated: free.filter((i) => i.delegate_to === 'claude'),
		ready: free.filter((i) => i.state === 'defined' && i.delegate_to !== 'claude')
	};
}
