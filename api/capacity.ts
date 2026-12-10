// I-368: every limit that bounds the pipeline's throughput, in one place, and the potential they
// leave. config.ts (cloudWorker, github) and the outbox's budgets read their numbers from here, so
// no copy can drift; gates/arch/potential-*.ts print potential() and their gates are ratchets: a
// change that lowers a potential fails, one that raises it moves the floor up on main. Pure: no
// environment, no clock, so a measure can import it.

/** The limits, as the code that enforces them reads them. */
export const CAPACITY = {
	cloudWorker: {
		/**
		 * I-250, I-287: three identical scheduled tasks (same prompt, environment and connector, no
		 * GitHub triggers), each with its own token, so starts spread over three limits of 30 an hour.
		 */
		tasks: [
			{ id: 'trig_01CDpCSTw3HzbKjYNHE81kqi', credential: 'cloudWorkerFire' },
			{ id: 'trig_015gg5CxjJ1bETdQSabGSHnx', credential: 'cloudWorkerFire2' },
			{ id: 'trig_01FJT3NQJdgoWa7wzLbD7tTj', credential: 'cloudWorkerFire3' }
		] as const,
		/** I-274: Claude's own limits on routine runs: 30 an hour per task, 100 per account (external). */
		taskPerHour: 30,
		accountPerHour: 100,
		/**
		 * I-287: all fires together, an hour: under the account's 100, leaving room for a person's own
		 * runs. Each task also keeps its own taskPerHour; a fire a task refuses (429) goes to the next.
		 */
		firesPerHour: 90,
		/** I-250: the outbox sends at most this many fires a minute. */
		firesPerMinute: 10,
		/**
		 * I-366: an intent's start waits while more than this many PR check runs wait for a runner
		 * (pr_facts). GitHub queues runs over actionsAtOnce rather than failing them, and a worker holds
		 * runners only while its PR's checks run, so the bound is the real queue, not workers at work.
		 * 4: main's own pipeline (ci, gates, promote, deploy) may queue behind a burst for a moment.
		 */
		queuedChecks: 4
	},
	github: {
		/** I-274: Actions jobs that may run at once on the organisation's plan (GitHub Free: 20; external). */
		actionsAtOnce: 20,
		/** I-249: the outbox's sends to GitHub, below its secondary limits (80 a minute, 500 an hour). */
		writes: { perMinute: 60, perHour: 400 }
	}
};

/** One potential: its value and the limit that binds it (the smallest). */
export type Potential = { value: number; bound: string };

const least = (limits: Record<string, number>): Potential => {
	const [bound, value] = Object.entries(limits).reduce((a, b) => (b[1] < a[1] ? b : a));
	return { value, bound };
};

/** What the limits let the pipeline do at most: higher is more throughput. */
export function potential(c: typeof CAPACITY = CAPACITY) {
	const cw = c.cloudWorker;
	return {
		/** Intent starts and wakes an hour: every fire is one worker run. */
		starts_per_hour: least({
			firesPerHour: cw.firesPerHour,
			'tasks × taskPerHour': cw.tasks.length * cw.taskPerHour,
			accountPerHour: cw.accountPerHour,
			'firesPerMinute × 60': cw.firesPerMinute * 60
		}),
		/** PR check runs running or queued before starts hold: the workers whose checks run at once. */
		checks_at_once: least({
			'actionsAtOnce + queuedChecks': c.github.actionsAtOnce + cw.queuedChecks
		}),
		/** Writes to GitHub an hour (checks, PRs, auto-merge, healing): what drains the pipeline. */
		github_writes_per_hour: least({
			'writes.perHour': c.github.writes.perHour,
			'writes.perMinute × 60': c.github.writes.perMinute * 60
		})
	};
}
