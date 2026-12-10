// The outbox's cloud worker adapter (I-250): fires of the worker's scheduled tasks, under the
// tasks' own budget and pause; a write to GitHub never waits for it.
import { getFire } from '../cloud-worker';
import { config } from '../config';
import { deliverFire, taskRoom, traceStarts } from '../ops/fire-tasks';
import { adapter } from './adapter';

/** I-250, I-285: a fire naming the intent it starts or wakes; I-287: did is its trace title. */
export type FireWrite = { kind: 'fire'; intent: string; text: string; did?: string };

export const claudeTasks = adapter<FireWrite>({
	budget: { perMinute: 10, perHour: config.cloudWorker.firesPerHour },
	reachable: () => !!getFire(),
	// I-287: fires also stay within what the worker tasks have left this hour, together; the task
	// with the most left takes each, and its answer names the task.
	room: taskRoom,
	sent: traceStarts,
	kinds: {
		fire: {
			key: (w) => `fire:${w.intent}`,
			deliver: async (_ctx, w, left) => ({ task: await deliverFire(w, left) })
		}
	}
});
