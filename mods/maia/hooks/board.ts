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
	/** I-162: the intents its description says come first, as intent.queue parses them. */
	needs?: string[];
};

/** I-162: what intent.queue answers: the free intents, which of their prerequisites still wait, the held one. */
export type Queue = {
	intents: ListedIntent[];
	pending: string[];
	held?: { id: string; name: string; state: string; pr_number: number | null } | null;
};

/** Not yet on main: what waits for such an intent waits still. */
const UNLANDED = ['idea', 'defined', 'working'];

/** The intents a description says come first: "needs I-1", "after I-1 and I-2" (I-152). */
export function prerequisites(description: string): string[] {
	const said = description.matchAll(
		/\b(?:needs|after|blocked by|depends on|waits for)\s+(I-\d+(?:(?:\s*,\s*|\s+and\s+)I-\d+)*)/gi
	);
	return [...said].flatMap((m) => m[1]!.toUpperCase().match(/I-\d+/g) ?? []);
}

/**
 * Free intents split into delegated (for workers) and ready (defined, for Take). `pending` names
 * the unlanded intents when the list is not the whole board (intent.queue, I-162).
 */
export function boardOf(list: ListedIntent[], pending?: string[]) {
	const free = list.filter(
		(i) => UNLANDED.includes(i.state) && !i.claim_agent && !i.pr_number && !i.needs_decision
	);
	const waiting = new Set(
		pending ?? list.filter((i) => UNLANDED.includes(i.state)).map((i) => i.name)
	);
	return {
		delegated: free.filter(
			(i) =>
				i.delegate_to === 'claude' &&
				!(i.needs ?? prerequisites(i.description ?? '')).some((n) => waiting.has(n))
		),
		ready: free.filter((i) => i.state === 'defined' && i.delegate_to !== 'claude')
	};
}
