// I-368: the measures behind the potential gates (gates/arch/potential-*.ts) read api/capacity.ts,
// so a change that lowers a limit lowers the value their ratchet holds, and raising one raises it.
// The judge's side (a lower value than main's fails a >= ratchet) is gates/ratchet-merge-base.
import { expect, test } from 'bun:test';
import { CAPACITY, potential } from '../api/capacity';
import { BUDGET } from '../api/outbox/github';

type Capacity = typeof CAPACITY;
const changed = (f: (c: Capacity) => void): Capacity => {
	const c = structuredClone(CAPACITY) as Capacity;
	f(c);
	return c;
};

test("main's potential: 90 starts an hour, 24 checks at once, 400 GitHub writes an hour", () => {
	const p = potential();
	expect(p.starts_per_hour).toEqual({ value: 90, bound: 'firesPerHour' });
	expect(p.checks_at_once.value).toBe(24);
	expect(p.github_writes_per_hour).toEqual({ value: 400, bound: 'writes.perHour' });
});

test('lowering firesPerHour lowers starts an hour; raising it moves the bound to the tasks', () => {
	const low = potential(
		changed((c) => {
			c.cloudWorker.firesPerHour = 60;
		})
	);
	expect(low.starts_per_hour.value).toBe(60);
	const high = potential(
		changed((c) => {
			c.cloudWorker.firesPerHour = 120;
		})
	);
	expect(high.starts_per_hour).toEqual({ value: 90, bound: 'tasks × taskPerHour' });
});

test('a hold of 8 workers (I-362) or fewer runners lowers checks at once', () => {
	expect(
		potential(
			changed((c) => {
				c.cloudWorker.queuedChecks = 0;
			})
		).checks_at_once.value
	).toBe(20);
	expect(
		potential(
			changed((c) => {
				c.github.actionsAtOnce = 8;
			})
		).checks_at_once.value
	).toBe(12);
	expect(
		potential(
			changed((c) => {
				c.github.actionsAtOnce = 40;
			})
		).checks_at_once.value
	).toBe(44);
});

test('fewer fires a minute or GitHub writes lower their potential', () => {
	expect(
		potential(
			changed((c) => {
				c.cloudWorker.firesPerMinute = 1;
			})
		).starts_per_hour.value
	).toBe(60);
	expect(
		potential(
			changed((c) => {
				c.github.writes.perMinute = 5;
			})
		).github_writes_per_hour.value
	).toBe(300);
});

test('the code that enforces the limits reads them from api/capacity.ts, not a copy', async () => {
	process.env.API_URL ??= 'http://localhost:0';
	const { config } = await import('../api/config');
	expect(config.cloudWorker.firesPerHour).toBe(CAPACITY.cloudWorker.firesPerHour);
	expect(config.cloudWorker.queuedChecks).toBe(CAPACITY.cloudWorker.queuedChecks);
	expect(config.cloudWorker.tasks).toBe(CAPACITY.cloudWorker.tasks);
	expect(config.github.actionsAtOnce).toBe(CAPACITY.github.actionsAtOnce);
	expect(BUDGET).toBe(CAPACITY.github.writes);
});

test('each measure prints its potential (gates/arch/potential-starts, -checks, -writes)', () => {
	const run = (f: string) =>
		Bun.spawnSync(['bun', `gates/arch/${f}.ts`])
			.stdout.toString()
			.trim()
			.split('\n')
			.at(-1);
	expect(run('potential-starts')).toBe('90');
	expect(run('potential-checks')).toBe('24');
	expect(run('potential-writes')).toBe('400');
});
